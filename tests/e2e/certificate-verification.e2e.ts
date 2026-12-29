import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";

/**
 * Certificates come from the generated manifest. The public surface is what
 * these cases exercise; the fixture only has to be a real row the seeded server
 * is serving. A missing seed must fail the test, not skip it.
 */
function fixtureByStatus(status: "active" | "revoked" | "superseded") {
	const certificate = fixtures().certificates[status];
	return requireFixture(certificate, `a ${status} certificate`);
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
  await expect(page.getByRole("textbox", {name:"Credential ID"})).toBeVisible();
  await expect(page.getByRole("button", {name:"Verify",exact:true})).toBeVisible();
  await expect(page.getByRole("button", { name: "Open more navigation" })).toBeVisible();
  await expect(page.getByRole("main").getByText("IEEE Sahrdaya", {exact:true})).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", {name:"IEEE SAHRDAYA",exact:true})).toBeVisible();
  const geometry = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("public certificate verification exposes the safe active credential projection", async ({ page }) => {
  const certificate = fixtureByStatus("active");
  const response = await page.goto(`/c/${certificate.token}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { name: "Verified credential" })).toBeVisible();
  await expect(page.getByText("ACTIVE", { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.recipientName, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.eventTitle, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.credentialId, { exact: true })).toBeVisible();
  if (certificate.recipientEmail) {
    await expect(page.getByText(certificate.recipientEmail, { exact: true })).toHaveCount(0);
  }
});

test("printed Credential IDs verify without a QR code", async ({ page }) => {
  const certificate = fixtureByStatus("active");
  const response = await page.goto(`/verify?id=${encodeURIComponent(certificate.credentialId)}`);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { name: "Verified credential" })).toBeVisible();
  await expect(page.getByText(certificate.recipientName, { exact: true })).toBeVisible();
  await expect(page.getByText(certificate.credentialId, { exact: true })).toBeVisible();
  if (certificate.recipientEmail) await expect(page.getByText(certificate.recipientEmail, { exact: true })).toHaveCount(0);
});

test("revoked and superseded credentials stay publicly verifiable", async ({ page }) => {
  const revoked = fixtureByStatus("revoked");
  let response = await page.goto(`/c/${revoked.token}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Revoked credential" })).toBeVisible();
  await expect(page.getByText("REVOKED", { exact: true })).toBeVisible();

  const superseded = fixtureByStatus("superseded");
  response = await page.goto(`/c/${superseded.token}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Superseded credential" })).toBeVisible();
  await expect(page.getByText("SUPERSEDED", { exact: true })).toBeVisible();
});

test("invalid tokens render an explicit invalid state without credential data", async ({ page }) => {
  const response = await page.goto(`/c/${"0".repeat(48)}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Invalid credential" })).toBeVisible();
  await expect(page.getByText("INVALID", { exact: true })).toBeVisible();
  await expect(page.getByText("No public record matches this reference.", { exact: true })).toBeVisible();
  await expect(page.locator("main dl,main a[download],main a[href$=pdf],main a[href$=png]")).toHaveCount(0);
});

test("PNG and PDF resources are deterministic, correctly typed and never cached", async ({ request }) => {
  const certificate = fixtureByStatus("active");
  const pngUrl = `/c/${certificate.token}/certificate.png`;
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

  const pdfUrl = `/c/${certificate.token}/certificate.pdf`;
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
