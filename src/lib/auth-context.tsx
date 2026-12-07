/**
 * Client auth context.
 *
 * The session is an HttpOnly cookie the browser cannot read, so this context
 * has no token to hold and no JWT to validate: it asks the server who the user
 * is (`/api/session`) and exposes the answer to the tree.
 *
 * The public surface — `user`, `status`, `signIn`, `signOut`, `signInError` —
 * is what the routes call; nothing here knows how the session is stored.
 */

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthUser } from "@/types";
import { USER_ROLES, type UserRole } from "@/lib/constants";
import { logError } from "./logger";

interface AuthContextValue {
	user: AuthUser | null;
	status: "loading" | "authenticated" | "unauthenticated";
	signIn: () => Promise<void>;
	signInError: string | null;
	signOut: () => void;
}

const noop = () => undefined;

const AuthContext = createContext<AuthContextValue>({
	user: null,
	status: "loading",
	signIn: async () => undefined,
	signInError: null,
	signOut: noop,
});

/** The shape `/api/session` returns. */
interface SessionPayload {
	user: {
		id: string;
		email?: string;
		name?: string;
		role?: string;
		avatar?: string;
	} | null;
	capabilities?: string[];
}

function mapUser(payload: SessionPayload["user"]): AuthUser | null {
	if (!payload?.id) return null;
	const rawRole = typeof payload.role === "string" ? payload.role : "user";
	const role: UserRole = (USER_ROLES as readonly string[]).includes(rawRole)
		? (rawRole as UserRole)
		: "user";
	return {
		id: payload.id,
		email: payload.email,
		name: payload.name,
		role,
	};
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
	const queryClient = useQueryClient();
	const [signInError, setSignInError] = useState<string | null>(null);
	const [user, setUser] = useState<AuthUser | null>(null);
	const [status, setStatus] = useState<AuthContextValue["status"]>("loading");

	useEffect(() => {
		let active = true;

		async function load() {
			try {
				const response = await fetch("/api/session", {
					headers: { Accept: "application/json" },
					credentials: "same-origin",
				});
				if (!response.ok) throw new Error(`session ${response.status}`);
				const payload = (await response.json()) as SessionPayload;
				if (!active) return;
				const next = mapUser(payload.user);
				setUser(next);
				setStatus(next ? "authenticated" : "unauthenticated");
			} catch (error) {
				if (!active) return;
				logError("auth-session", error);
				setUser(null);
				setStatus("unauthenticated");
			}
		}

		void load();

		// Revalidate when returning to the tab so a sign-out or role change in
		// another tab is reflected promptly.
		const onVisibility = () => {
			if (document.visibilityState === "visible") void load();
		};
		const onFocus = () => {
			void load();
		};
		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("focus", onFocus);

		return () => {
			active = false;
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("focus", onFocus);
		};
	}, []);

	useEffect(() => {
		// Keys include the account id, so a switch cannot read another account's
		// cached capabilities. Revalidate whenever an identity or role is present;
		// the unauthenticated key is never used to render capabilities.
		if (user?.id) void queryClient.invalidateQueries({ queryKey: ["workspace-me"] });
	}, [user?.id, user?.role, queryClient]);

	const signIn = useCallback(async () => {
		setSignInError(null);
		// Full navigation: the server owns the OAuth code exchange and the cookie.
		window.location.assign("/auth/google");
	}, []);

	const signOut = useCallback(() => {
		// POST so a cross-site <img> cannot sign the user out.
		const form = document.createElement("form");
		form.method = "POST";
		form.action = "/auth/logout";
		document.body.appendChild(form);
		form.submit();
	}, []);

	return (
		<AuthContext.Provider value={{ user, status, signIn, signInError, signOut }}>
			{children}
		</AuthContext.Provider>
	);
}

export function useAuth(): AuthContextValue {
	return useContext(AuthContext);
}
