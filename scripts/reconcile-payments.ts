/**
 * One-off reconciliation for an isolated database. Production runs this
 * inside the web scheduler, which shares polling order and retry backoff
 * across ticks. Do not run an additional cron against that database.
 */

import { closeDatabase } from "../src/lib/db.server";
import { sessions } from "../src/server/auth/identity.server";
import { reconcileExpiredRegistrations } from "../src/server/payments/reconcile";

async function main() {
	const result = await reconcileExpiredRegistrations();
	const prunedSessions = await sessions.deleteExpired();
	console.log(
		JSON.stringify({
			at: new Date().toISOString(),
			scanned: result.scanned,
			released: result.released,
			keptForProvider: result.keptForProvider,
			skipped: result.skipped,
			releasedIds: result.releasedIds,
			prunedSessions,
		}),
	);
}

main()
	.catch((error) => {
		console.error("[reconcile-payments] pass failed:", error);
		process.exitCode = 1;
	})
	.finally(() => {
		closeDatabase();
	});
