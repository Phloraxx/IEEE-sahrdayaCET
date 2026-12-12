import QRCode from "qrcode";
import { signIn } from "./support/session";
import { fixtures, requireFixture } from "./support/fixtures";
import { expect, test } from "@playwright/test";

const f = fixtures();
const registration = requireFixture(f.registrations.attendance, "the attendance registration");
const fixture = {
  eventId: requireFixture(f.events.attendance?.id, "the attendance event"),
  ticketId: requireFixture(registration.ticketId, "the attendance ticket"),
  attendeeName: requireFixture(registration.email ? "E2E Attendee" : "", "the attendance attendee"),
};

test.describe("Attendance V2 browser lifecycle", () => {
  test.describe.configure({ mode: "serial" });

  let scannerHref = "";

  test("organizer turns a sessionless event into session attendance", async ({ page }) => {
    await signIn(page.context());
    await page.goto(`/admin/events/${fixture.eventId}?tab=attendance`);
    await expect(page.getByText("Legacy single check-in is active", { exact: true })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "Add session" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Add attendance session" })).toBeVisible();
    await dialog.getByLabel("Session name *").fill("E2E Core Session");
    await dialog.getByRole("button", { name: "Save session" }).click();
    await expect(page.getByText("Session attendance", { exact: true })).toBeVisible();
    await expect(page.getByText("E2E Core Session", { exact: true })).toBeVisible();
    const scannerLink = page.getByRole("link", { name: "Open scanner" });
    await expect(scannerLink).toBeVisible();
    scannerHref = (await scannerLink.getAttribute("href")) || "";
    expect(scannerHref).toContain(`/admin/check-in?event=${fixture.eventId}&session=`);

    await page.getByRole("button", { name: "Attendees" }).click();
    await expect(page.getByText(fixture.attendeeName, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check in", exact: true })).toHaveCount(0);
  });

  test("session scanner records, corrects, restores and rejects duplicates", async ({ page }) => {
    await signIn(page.context());
    expect(scannerHref).not.toBe("");
    await page.goto(scannerHref);
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();
    await expect(page.getByText("E2E Core Session", { exact: true }).first()).toBeVisible();
    const ticketInput = page.getByPlaceholder("TKT-…");
    await ticketInput.fill(fixture.ticketId);
    await page.getByRole("button", { name: "Record", exact: true }).click();
    const scanStatus = page.getByRole("status");
    await expect(scanStatus).toContainText("Attendance recorded");
    await expect(scanStatus.getByText(fixture.attendeeName, { exact: true })).toBeVisible();
    await expect(page.getByText(fixture.attendeeName, { exact: true }).last()).toBeVisible();
    await expect(page.getByText(fixture.ticketId, { exact: true }).last()).toBeVisible();
    const presentCard = page.getByText("Present", { exact: true }).locator("..");
    await expect(presentCard.getByText("1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Correct", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Correct", exact: true }).click();
    let correctionDialog = page.getByRole("dialog");
    await expect(correctionDialog.getByRole("heading", { name: "Correct attendance" })).toBeVisible();
    const append = correctionDialog.getByRole("button", { name: "Append correction" });
    await expect(append).toBeDisabled();
    await correctionDialog.getByLabel("Reason *").fill("E2E accidental desk scan");
    await append.click();
    await expect(page.getByRole("status").getByText("Attendance corrected", { exact: true })).toBeVisible();
    await expect(presentCard.getByText("0", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    correctionDialog = page.getByRole("dialog");
    await expect(correctionDialog.getByRole("heading", { name: "Restore attendance" })).toBeVisible();
    await correctionDialog.getByLabel("Reason *").fill("E2E verified attendee was present");
    await correctionDialog.getByRole("button", { name: "Append correction" }).click();
    await expect(page.getByRole("status").getByText("Attendance restored", { exact: true })).toBeVisible();
    await expect(presentCard.getByText("1", { exact: true })).toBeVisible();

    await ticketInput.fill(fixture.ticketId);
    await page.getByRole("button", { name: "Record", exact: true }).click();
    // A duplicate is an alert (not the success `status` region), and the current
    // wording is explicit about the session.
    await expect(page.getByRole("alert")).toContainText("Attendee is already present for this session");
  });

  test("session scanner remains usable without horizontal overflow on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page.context());
    await page.goto(scannerHref);
    await expect(page.getByRole("heading", { name: "Attendance console" })).toBeVisible();
    await expect(page.getByPlaceholder("TKT-…")).toBeVisible();
    const geometry = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
  });

  test("a camera QR for the restored ticket reports a duplicate and stops scanning", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await signIn(page.context());
    await page.goto(scannerHref);
    await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
    // Supply actual video frames. Exercise the fallback decoder, URL parsing,
    // assignment checks and recorded session without a physical device.
    const code = await QRCode.toDataURL(`${f.baseURL  }/ticket/${  fixture.ticketId}`, { width: 440 });
    await page.evaluate(async (data) => {
      Object.defineProperty(window, "BarcodeDetector", { value: undefined });
      const img = new Image();
      img.src = data;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 440;
      const ctx = canvas.getContext("2d")!;
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(15);
        const timer = window.setInterval(() => {
          if (!stream.active) window.clearInterval(timer);
          else ctx.drawImage(img, 0, 0);
        }, 90);
        return stream;
      };
    }, code);
    const start = page.getByRole("button", { name: "Start continuous scan" });
    await start.click();
    await expect(page.getByRole("alert")).toContainText("Attendee is already present for this session");
    await expect(start).toBeVisible();
    await expect(
      page.getByText("Present", { exact: true }).locator("..").getByText("1", { exact: true }),
    ).toBeVisible();
  });
});
