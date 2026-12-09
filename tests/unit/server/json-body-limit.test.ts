import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { MAX_JSON_BYTES, readJsonBody } from "@/server/http/api";
import { MAX_UPLOAD_BYTES } from "@/server/uploads/store";

/**
 * The HTTP boundary the collection handlers, the registration command and the
 * upload route share.
 *
 * The cap used to be re-declared in each route that parsed its own body, and the
 * copies drifted: the collection endpoint had no cap at all. `readJsonBody` is
 * now the one reader, and these tests pin what it accepts and what it refuses
 * without a running server.
 */

function jsonRequest(body: string, headers: Record<string, string> = {}): Request {
	return new Request("http://internal/api", {
		method: "POST",
		headers: { "Content-Type": "application/json", ...headers },
		body,
	});
}

describe("shared JSON body reader", () => {
	it("accepts a JSON object", async () => {
		await expect(readJsonBody(jsonRequest('{"title":"Workshop"}'))).resolves.toEqual({
			ok: true,
			body: { title: "Workshop" },
		});
	});

	it("refuses a body that declares more than the cap, with 413", async () => {
		const request = jsonRequest("{}", { "Content-Length": String(MAX_JSON_BYTES + 1) });
		await expect(readJsonBody(request)).resolves.toMatchObject({ ok: false, status: 413, code: "BODY_TOO_LARGE" });
	});

	it("refuses an array, a scalar and malformed JSON, with 400", async () => {
		for (const body of ["[]", '"text"', "1", "null", "{not json"]) {
			await expect(readJsonBody(jsonRequest(body))).resolves.toMatchObject({ ok: false, status: 400, code: "INVALID_BODY" });
		}
	});

	it("keeps the documented cap at 256 KiB", () => {
		// Other routes and docs quote this number; change them together.
		expect(MAX_JSON_BYTES).toBe(256 * 1024);
	});
});

describe("upload envelope", () => {
	it("caps a single image at 5 MB and the whole envelope above it", () => {
		expect(MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024);
		// The route adds room for part headers and field text on top of the image.
		const source = readFileSync(
			resolve(process.cwd(), "src/routes/api.uploads.$collection.$recordId.$field.ts"),
			"utf8",
		);
		expect(source).toContain("MAX_UPLOAD_BYTES + 1024 * 1024");
	});

	it("reads the upload body through the streamed byte-bounded formData reader", () => {
		const source = readFileSync(
			resolve(process.cwd(), "src/routes/api.uploads.$collection.$recordId.$field.ts"),
			"utf8",
		);
		expect(source).toContain("readBoundedFormData(request, MAX_REQUEST_BYTES)");
		expect(source).not.toContain("request.formData(");
	});
});
