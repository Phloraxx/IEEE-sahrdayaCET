import { execute, isoInDays, nowIso, selectAll, selectOne, withTransaction } from "@/lib/db.server";

export interface UserRow {
	id: string;
	email: string;
	email_verified: number;
	name: string | null;
	display_name: string | null;
	avatar: string | null;
	role: string;
	google_sub: string | null;
	last_login_at: string | null;
	created_at: string;
	updated_at: string;
}

export const users = {
	/** Find by primary key. */
	async findById(id: string): Promise<UserRow | undefined> {
		const row = await selectOne<UserRow>("SELECT * FROM users WHERE id = ?", [id]);
		return row;
	},

	/** Find by Google subject — the primary lookup for sign-in. */
	async findByGoogleSub(googleSub: string): Promise<UserRow | undefined> {
		return await selectOne<UserRow>("SELECT * FROM users WHERE google_sub = ?", [googleSub]);
	},

	/** Find by email, case-insensitively. */
	async findByEmail(email: string): Promise<UserRow | undefined> {
		return await selectOne<UserRow>("SELECT * FROM users WHERE lower(email) = lower(?)", [email]);
	},

	/**
	 * Create or update the row for a Google identity.
	 *
	 * Matching order matters: `google_sub` first (stable across email changes),
	 * then verified email (links a pre-existing directory record to its Google
	 * account on first sign-in). Returns the resulting row.
	 */
	async upsertFromGoogle(input: {
		googleSub: string;
		email: string;
		emailVerified: boolean;
		name?: string | null;
		avatar?: string | null;
	}): Promise<UserRow> {
		return withTransaction(async () => {
			const email = input.email.trim().toLowerCase();
			// Linking a pre-existing directory record to a Google identity is only
			// safe when Google says the address is verified. The flag was stored and
			// never consulted.
			const existing = await users.findByGoogleSub(input.googleSub);
			const byEmail = existing ? undefined : await users.findByEmail(email);
			if (byEmail && !input.emailVerified) {
				throw new Error("Google did not verify this email address");
			}
			if (byEmail?.google_sub && byEmail.google_sub !== input.googleSub) {
				throw new Error("This email address is already linked to a different Google identity");
			}
			if (byEmail) {
				const delegation = await selectOne(
					"SELECT 1 FROM organization_assignments WHERE user_id = ? AND active = 1 LIMIT 1",
					[byEmail.id],
				);
				if (byEmail.role === "admin" || byEmail.role === "execom" || delegation) {
					throw new Error("Establish the Google identity before granting privileged access");
				}
			}
			const matched = existing ?? byEmail;

			const timestamp = nowIso();

			if (matched) {
				await execute(
					`UPDATE users
					    SET google_sub = ?, email = ?, email_verified = ?,
					        name = coalesce(?, name), avatar = coalesce(?, avatar),
					        last_login_at = ?
					  WHERE id = ?`,
					[
						input.googleSub,
						email,
						input.emailVerified,
						input.name ?? null,
						input.avatar ?? null,
						timestamp,
						matched.id,
					],
				);
				return (await users.findById(matched.id)) as UserRow;
			}

			const id = crypto.randomUUID();
			await execute(
				`INSERT INTO users (id, email, email_verified, name, avatar, role, google_sub, last_login_at)
				 VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`,
				[
					id,
					email,
					input.emailVerified,
					input.name ?? null,
					input.avatar ?? null,
					input.googleSub,
					timestamp,
				],
			);
			return (await users.findById(id)) as UserRow;
		});
	},

	/** Users with no Google identity — they exist but cannot sign in. */
	async listUnlinked(): Promise<UserRow[]> {
		return await selectAll<UserRow>(
			"SELECT * FROM users WHERE google_sub IS NULL ORDER BY lower(email)",
		);
	},

	async count(): Promise<number> {
		const row = await selectOne<{ n: number }>("SELECT count(*) AS n FROM users");
		return row?.n ?? 0;
	},
};

export interface SessionRow {
	id: string;
	token_hash: string;
	user_id: string;
	created_at: string;
	expires_at: string;
	last_seen_at: string;
	user_agent: string | null;
	ip_hash: string | null;
}

export const sessions = {
	/**
	 * Create a session for `userId` and return the opaque token.
	 *
	 * Only the sha256 of the token is stored, so a database leak does not hand
	 * out live sessions.
	 */
	async create(input: {
		userId: string;
		token: string;
		tokenHash: string;
		ttlDays: number;
		userAgent?: string | null;
		ipHash?: string | null;
	}): Promise<SessionRow> {
		const id = crypto.randomUUID();
		const timestamp = nowIso();
		await execute(
			`INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_hash)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			[
				id,
				input.tokenHash,
				input.userId,
				timestamp,
				isoInDays(input.ttlDays),
				timestamp,
				input.userAgent ?? null,
				input.ipHash ?? null,
			],
		);
		return (await sessions.findById(id)) as SessionRow;
	},

	async findById(id: string): Promise<SessionRow | undefined> {
		return await selectOne<SessionRow>("SELECT * FROM sessions WHERE id = ?", [id]);
	},

	/** Look up a live session by the token's hash, with its user. */
	async findLiveByTokenHash(
		tokenHash: string,
	): Promise<{ session: SessionRow; user: UserRow } | undefined> {
		const session = await selectOne<SessionRow>(
			"SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?",
			[tokenHash, nowIso()],
		);
		if (!session) return undefined;
		const user = await users.findById(session.user_id);
		if (!user) return undefined;
		return { session, user };
	},

	/** Slide the expiry forward, capped by an optional absolute lifetime from `created_at`. */
	async touch(id: string, ttlDays: number, maxAbsoluteDays?: number): Promise<string> {
		const timestamp = nowIso();
		let expiresAt = isoInDays(ttlDays);
		if (maxAbsoluteDays && maxAbsoluteDays > 0) {
			const existing = await selectOne<{ created_at: string }>(
				"SELECT created_at FROM sessions WHERE id = ?",
				[id],
			);
			const createdMs = existing ? Date.parse(existing.created_at) : NaN;
			if (Number.isFinite(createdMs)) {
				const maxAt = new Date(createdMs + maxAbsoluteDays * 24 * 60 * 60 * 1000).toISOString();
				if (maxAt < expiresAt) expiresAt = maxAt;
			}
		}
		await execute("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", [
			timestamp,
			expiresAt,
			id,
		]);
		return expiresAt;
	},

	/** Revoke one session (logout). */
	async delete(id: string): Promise<boolean> {
		return (await execute("DELETE FROM sessions WHERE id = ?", [id])) > 0;
	},

	/** Revoke every session for a user (e.g. role change, compromise). */
	async deleteForUser(userId: string): Promise<number> {
		return await execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
	},

	/** Housekeeping: drop expired rows. */
	async deleteExpired(): Promise<number> {
		return await execute("DELETE FROM sessions WHERE expires_at <= ?", [nowIso()]);
	},

	async count(): Promise<number> {
		const row = await selectOne<{ n: number }>("SELECT count(*) AS n FROM sessions");
		return row?.n ?? 0;
	},
};
