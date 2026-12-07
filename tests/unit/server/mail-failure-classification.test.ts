/**
 * SMTP failure classification: a 5xx rejection or a nodemailer envelope/auth
 * error must stop retrying, while a 4xx/timeout stays retryable.
 */

import { describe, expect, it } from "vitest";

process.env.SQLITE_PATH = ":memory:";
process.env.UPLOADS_DIR = "/tmp/opencode/mail-classify-uploads";
process.env.APP_SECRET = "mail-classify-secret-at-least-32-bytes";
process.env.GOOGLE_CLIENT_ID = "test-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.APP_URL = "http://localhost:5173";
process.env.NODE_ENV = "test";

const { classifySmtpFailure } = await import("@/server/mail/send");

describe("classifySmtpFailure", () => {
	it("treats a 5xx reply as permanent", () => {
		expect(classifySmtpFailure({ responseCode: 550 })).toEqual({ permanent: true, code: "SMTP_PERMANENT" });
		expect(classifySmtpFailure({ responseCode: 554 })).toEqual({ permanent: true, code: "SMTP_PERMANENT" });
	});

	it("treats envelope, auth and message errors as permanent", () => {
		for (const code of ["EAUTH", "EENVELOPE", "EMESSAGE"]) {
			expect(classifySmtpFailure({ code })).toEqual({ permanent: true, code: "SMTP_PERMANENT" });
		}
	});

	it("keeps a 4xx reply, a timeout and a socket error retryable", () => {
		for (const error of [
			{ responseCode: 421 },
			{ code: "ETIMEDOUT" },
			{ code: "ECONNECTION" },
			new Error("socket closed"),
		]) {
			expect(classifySmtpFailure(error)).toEqual({ permanent: false, code: "SMTP_TEMPORARY" });
		}
	});
});
