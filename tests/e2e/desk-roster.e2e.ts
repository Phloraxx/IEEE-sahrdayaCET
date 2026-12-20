import { expect, test } from "@playwright/test";
import QRCode from "qrcode";
import { signInAs } from "./support/session";
import { fixtures } from "./support/fixtures";
const f = fixtures();
test("event desk lookup respects scope, masks tickets and reviews image before recording", async ({
  context,
  page,
}) => {
  await signInAs(context, f.personas.checkin!);
  const id = f.events.attendance!.id;
  const path = `/admin/check-in/roster?event=${id}`;
  await page.goto(`/admin/check-in?event=${id}`);
  // Use the browser's loopback test context. Standalone API requests follow the anonymous redirect.
  const status = (url: string) =>
    page.evaluate(
      async (u) => (await fetch(u, { redirect: "error" })).status,
      url,
    );
  expect(
    await status(
      `/admin/check-in/roster?event=${f.registrations.attendee!.eventId}`,
    ),
  ).toBe(403);
  expect(await status(`${path}&session=wrong`)).toBe(400);
  await page.getByLabel("Search attendees").fill("0001");
  const roster = page.getByLabel("Attendee lookup");
  await expect(roster).toContainText("E2E Attendee");
  await expect(roster).not.toContainText(f.registrations.attendance!.ticketId!);
  await expect(roster).not.toContainText("@");
  const qr = await QRCode.toBuffer(
    "https://example.test/ticket/TKT-REVIEW-0001",
  );
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "ticket.png", mimeType: "image/png", buffer: qr });
  await expect(page.getByPlaceholder("TKT-…")).toHaveValue("TKT-REVIEW-0001");
  await expect(page.getByText("Review ticket")).toBeVisible();
});
test("a stale event link never selects another desk automatically", async ({
  page,
  context,
}) => {
  await signInAs(context, "e2e-execom@example.test");
  await page.goto("/admin/check-in?event=missing");
  await expect(page.getByText(/This event is unavailable/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Start continuous scan/ }),
  ).toBeDisabled();
  await page.goto(
    `/admin/check-in?event=${f.events.attendance!.id}&session=retired`,
  );
  await expect(
    page.getByText(/This checkpoint is no longer available/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Start continuous scan/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Load current checkpoint" }).click();
  await expect(
    page.getByRole("button", { name: /Start continuous scan/ }),
  ).toBeEnabled();
});
test("cancel pending camera permission and release late streams", async ({
  page,
  context,
}) => {
  await signInAs(context, "e2e-execom@example.test");
  await page.addInitScript(() => {
    const video = document.createElement("canvas");
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: () =>
        new Promise<MediaStream>((resolve) => {
          document.addEventListener(
            "test-permission",
            () => {
              const stream = video.captureStream(15);
              resolve(stream);
              setTimeout(
                () =>
                  (document.body.dataset.track =
                    stream.getVideoTracks()[0]?.readyState),
                50,
              );
            },
            { once: true },
          );
        }),
    });
  });
  await page.goto(`/admin/check-in?event=${f.events.attendance!.id}`);
  await page.getByRole("button", { name: /Start continuous scan/ }).click();
  await page.getByRole("button", { name: "Cancel camera request" }).click();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("test-permission")),
  );
  await expect(page.locator("body")).toHaveAttribute("data-track", "ended");
  await expect(
    page.getByRole("button", { name: /Start continuous scan/ }),
  ).toBeEnabled();
  const results = page.getByRole("region", { name: "Attendee results" });
  await results.focus();
  await expect(results).toBeFocused();
});
