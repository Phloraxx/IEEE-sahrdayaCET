import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";
import { DB_PATH, hasSessionFixture } from "./support/session";

type CertificateRecord = {
  verificationToken: string;
  recipientNameSnapshot: string;
  recipientEmailSnapshot?: string;
  eventTitleSnapshot: string;
  credentialId: string;
  status: "active" | "revoked" | "superseded";
};

/**
 * Certificates are read straight out of the database under test. The public
 * surface is what these cases exercise, so the fixture only has to be a real
 * row in whatever database the server is serving.
 */
function fixtureByStatus(status: CertificateRecord["status"]): CertificateRecord {
	if (!hasSessionFixture()) throw new Error("E2E_SQLITE_PATH is not configured");
	const db = new Database(DB_PATH, { readonly: true });
	try {
		const row = db
			.prepare(
				`SELECT verification_token AS verificationToken,
				        recipient_name_snapshot AS recipientNameSnapshot,
				        recipient_email_snapshot AS recipientEmailSnapshot,
				        event_title_snapshot AS eventTitleSnapshot,
				        credential_id AS credentialId,
				        status
				   FROM certificates WHERE status = ? ORDER BY issued_at DESC LIMIT 1`,
			)
			.get(status) as CertificateRecord | undefined;
		if (!row) throw new Error(`No ${status} certificate in ${DB_PATH}`);
		return row;
	} finally {
		db.close();
	}
}

function sha256(value: Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

test("certificate verification uses the public-site design shell on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/verify");
  await expect(page.getByRole("heading", { name: "Verify a certificate." })).toBeVisible();
  await expect(page.getByText("01", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Public registry", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open more navigation" })).toBeVisible();
  await expect(page.getByText("IEEE", { exact: true }).last()).toBeVisible();
  await expect(page.getByText("SAHRDAYA", { exact: true }).last()).toBeVisible();
  const geometry = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("public certificate verification exposes the safe active credential projection", async ({ page }) => {
  const certificate = fixtureByStatus("active");
  const response = await page.goto(`/c/${certificate.verificationToken}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { name: "Verified credential" })).toBeVisible();
  await expect(page.getByText("ACTIVE", { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.recipientNameSnapshot, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.eventTitleSnapshot, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.credentialId, { exact: true })).toBeVisible();
  if (certificate.recipientEmailSnapshot) {
    await expect(page.getByText(certificate.recipientEmailSnapshot, { exact: true })).toHaveCount(0);
  }
});

test("printed Credential IDs verify without a QR code", async ({ page }) => {
  const certificate = fixtureByStatus("active");
  const response = await page.goto(`/verify?id=${encodeURIComponent(certificate.credentialId)}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { name: "Verified credential" })).toBeVisible();
  await expect(page.getByText(certificate.recipientNameSnapshot, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.credentialId, { exact: true })).toBeVisible();
  if (certificate.recipientEmailSnapshot) await expect(page.getByText(certificate.recipientEmailSnapshot, { exact: true })).toHaveCount(0);
});

test("revoked and superseded credentials stay publicly verifiable", async ({ page }) => {
  const revoked = fixtureByStatus("revoked");
  let response = await page.goto(`/c/${revoked.verificationToken}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Revoked credential" })).toBeVisible();
  await expect(page.getByText("REVOKED", { exact: true })).toBeVisible();

  const superseded = fixtureByStatus("superseded");
  response = await page.goto(`/c/${superseded.verificationToken}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Superseded credential" })).toBeVisible();
  await expect(page.getByText("SUPERSEDED", { exact: true })).toBeVisible();
});

test("invalid tokens render an explicit invalid state without credential data", async ({ page }) => {
  const response = await page.goto(`/c/${"0".repeat(48)}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Invalid credential" })).toBeVisible();
  await expect(page.getByText("INVALID", { exact: true })).toBeVisible();
  await expect(page.getByText("No public record", { exact: true })).toBeVisible();
});

test("PNG and PDF resources are deterministic, correctly typed and never cached", async ({ request }) => {
  const certificate = fixtureByStatus("active");
  const pngUrl = `/c/${certificate.verificationToken}/certificate.png`;
  const firstPng = await request.get(pngUrl);
  const secondPng = await request.get(pngUrl);
  expect(firstPng.status()).toBe(200);
  expect(firstPng.headers()["content-type"]).toContain("image/png");
  expect(firstPng.headers()["cache-control"]).toBe("no-store");
  expect(firstPng.headers()["x-content-type-options"]).toBe("nosniff");
  expect(firstPng.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(firstPng.headers()["content-disposition"]).toContain(`${certificate.credentialId}.png`);
  const pngA = await firstPng.body();
  const pngB = await secondPng.body();
  expect(pngA.subarray(0, 8)).toEqual(Buffer.from("89504e470d0a1a0a", "hex"));
  expect(sha256(pngA)).toBe(sha256(pngB));

  const pdfUrl = `/c/${certificate.verificationToken}/certificate.pdf`;
  const firstPdf = await request.get(pdfUrl);
  const secondPdf = await request.get(pdfUrl);
  expect(firstPdf.status()).toBe(200);
  expect(firstPdf.headers()["content-type"]).toContain("application/pdf");
  expect(firstPdf.headers()["cache-control"]).toBe("no-store");
  expect(firstPdf.headers()["x-content-type-options"]).toBe("nosniff");
  expect(firstPdf.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(firstPdf.headers()["content-disposition"]).toContain(`${certificate.credentialId}.pdf`);
  const pdfA = await firstPdf.body();
  const pdfB = await secondPdf.body();
  expect(pdfA.subarray(0, 5).toString()).toBe("%PDF-");
  expect(sha256(pdfA)).toBe(sha256(pdfB));

  const missing = await request.get(`/c/${"0".repeat(48)}/certificate.png`);
  expect(missing.status()).toBe(404);
});
