import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";
import { signInAs } from "./support/session";

const f = fixtures();
const event = requireFixture(f.events.attendee, "the attendee event");
const registration = requireFixture(f.registrations.attendee, "the attendee ticket");
const fixture = {
  email: requireFixture(registration.email, "the attendee email"),
  eventTitle: event.title,
  eventSlug: event.slug,
  ticketId: requireFixture(registration.ticketId, "the attendee ticket id"),
};

const waitlistEvent = requireFixture(f.events.waitlist, "the waitlist event");
const waitlistFixture = {
  email: requireFixture(f.personas.waitlist, "the waitlist persona"),
  eventId: waitlistEvent.id,
  eventTitle: waitlistEvent.title,
};

const refundEvent = requireFixture(f.events.paid, "the paid event");
const refundFixture = {
  email: requireFixture(f.personas.refund, "the refund persona"),
  eventTitle: refundEvent.title,
  registrationId: requireFixture(f.registrations.refund?.id, "the refund registration"),
};

const certificateFixture = {
  email: requireFixture(f.personas.cert, "the certificate persona"),
  eventTitle: requireFixture(f.events.completed?.title, "the completed event"),
  certificateToken: requireFixture(f.certificates.myEvents?.token, "the attendee certificate"),
};

test.describe("My Events attendee continuity", () => {
  test("upcoming attendee sees private access, ticket and calendar continuity", async ({ page }) => {
    await signInAs(page.context(), fixture.email);
    await page.goto("/my-events");

    await expect(page.getByRole("heading", { name: "My events." })).toBeVisible();
    const card = page.getByRole("article").filter({ hasText: fixture.eventTitle });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: "Join event" })).toHaveAttribute(
      "href",
      "https://meet.example.test/ci-private-room",
    );
    // The card shows the stored private join instructions. The old
    // "attendee name shown on your ticket" sentence is no longer part of the
    // card's promise, so this asserts the copy the page actually renders.
    await expect(card.getByText("The session starts on time. Keep this page open for the joining link.")).toBeVisible();
    await expect(card.getByRole("link", { name: "Ticket", exact: true })).toHaveAttribute(
      "href",
      `/ticket/${fixture.ticketId}`,
    );
  });

  test("ticket holder gets the attendee hub while private links stay owner-only", async ({ page }) => {
    await signInAs(page.context(), fixture.email);
    await page.goto(`/ticket/${fixture.ticketId}`);
    const hub = page.getByTestId("ticket-attendee-hub");
    await expect(hub).toBeVisible();
    await expect(hub.getByText("Changed after publish")).toBeVisible();
    await expect(hub.getByText("Bring laptop charger")).toHaveCount(0);
    await expect(hub.getByRole("link", { name: "WhatsApp group" })).toHaveAttribute("href", "https://chat.whatsapp.com/ci-private-group");
    await expect(hub.getByRole("link", { name: "Join online" })).toHaveAttribute("href", "https://meet.example.test/ci-private-room");
    await expect(hub.getByRole("link", { name: "Event resource" })).toHaveAttribute("href", "https://example.test/event-guide");
    await expect(hub.getByRole("link", { name: "events@example.test" })).toHaveAttribute("href", "mailto:events@example.test");
    await expect(hub.getByRole("link", { name: "Instagram" })).toHaveAttribute("href", "https://www.instagram.com/ieee_sahrdaya_sb/");
    await expect(hub.getByRole("link", { name: "LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/company/ieee-sahrdaya-sb/");
    await expect(hub.getByRole("link", { name: "YouTube" })).toHaveAttribute("href", "https://www.youtube.com/@ieeesahrdaya");
  });

  test("anonymous ticket view never renders attendee-only links", async ({ page }) => {
    await page.goto(`/ticket/${fixture.ticketId}`);
    const hub = page.getByTestId("ticket-attendee-hub");
    await expect(hub).toBeVisible();
    await expect(hub.getByRole("link", { name: "Event resource" })).toBeVisible();
    await expect(hub.getByRole("link", { name: "WhatsApp group" })).toHaveCount(0);
    await expect(hub.getByRole("link", { name: "Join online" })).toHaveCount(0);
  });

  test("ticket holder sees the QR and the event hub", async ({ page }) => {
    // Join details are resolved by the ticket route's loader now; there is no
    // client call left to intercept. The QR and hub render from that one read.
    await signInAs(page.context(), fixture.email);
    await page.goto(`/ticket/${fixture.ticketId}`);
    await expect(page.getByAltText("Event ticket QR code")).toBeVisible();
    await expect(page.getByRole("heading", { name: fixture.eventTitle })).toBeVisible();
  });

  test("calendar endpoint returns a stable downloadable event record", async ({ request }) => {
    const response = await request.get(`/events/${fixture.eventSlug}/calendar.ics`);
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["content-type"]).toContain("text/calendar");
    const body = await response.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("BEGIN:VEVENT");
    expect(body).toContain(`SUMMARY:${fixture.eventTitle.replace(/,/g, "\\,")}`);
    expect(body).toContain(`URL:`);
  });

  test("authenticated navbar exposes My Events", async ({ page }) => {
    await signInAs(page.context(), fixture.email);
    await page.goto("/events");
    await page.waitForSelector('html[data-hydrated="true"]');
    await page.getByRole("button", { name: "Open more navigation" }).click();
    await expect(page.getByRole("link", { name: "My Events" })).toBeVisible();
  });

  test("recipient sees issued certificate from their own attendee record", async ({ page }) => {
    await signInAs(page.context(), certificateFixture.email);
    await page.goto("/my-events");

    const card = page.getByRole("article").filter({ hasText: certificateFixture.eventTitle });
    await expect(card).toBeVisible();
    const certificateLink = card.locator(`a[href="/c/${certificateFixture.certificateToken}"]`);
    await expect(certificateLink).toBeVisible();
    await expect(certificateLink).toContainText(/certificate/i);
  });

  test("My Events remains usable at 390px without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page.context(), fixture.email);
    await page.goto("/my-events");
    await expect(page.getByRole("heading", { name: "My events." })).toBeVisible();
    await expect(page.getByText(fixture.eventTitle, { exact: true }).first()).toBeVisible();
    const geometry = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
  });

  test("reserved waitlist offer can be claimed without another attendee stealing it", async ({ page }) => {
    await signInAs(page.context(), waitlistFixture.email);
    await page.goto("/my-events");
    await expect(page.getByRole("heading", { name: "Waitlist." })).toBeVisible();
    await expect(page.getByText(waitlistFixture.eventTitle, { exact: true })).toBeVisible();
    await expect(page.getByText("A seat is reserved for you")).toBeVisible();
    await page.getByRole("link", { name: "Claim seat" }).click();
    await expect(page).toHaveURL(new RegExp(`/register/${waitlistFixture.eventId}$`));
    await expect(page.getByText("Reserved waitlist place", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "A seat is held for you." })).toBeVisible();
    await page.getByPlaceholder("+91 98765 43210").fill("9876543210");
    await page.getByPlaceholder("Your college or institution").fill("Sahrdaya College");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Confirm free registration" }).click();
    await expect(page).toHaveURL(/\/ticket\//);
  });

  test("paid attendee submits a refund request without cancelling the paid registration", async ({ page }) => {
    await signInAs(page.context(), refundFixture.email);
    await page.goto("/my-events");
    const card = page.getByRole("article").filter({ hasText: refundFixture.eventTitle });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Request cancellation" }).click();
    // The dialog's current copy names the finance team and says the paid
    // registration stays valid until the refund is actually completed.
    await expect(page.getByRole("dialog")).toContainText("Your paid registration stays valid until a refund is actually completed.");
    await page.getByRole("button", { name: "Send refund request" }).click();
    await expect(card.getByText(/refund request is awaiting an organiser decision/i)).toBeVisible();
    await expect(card.getByText("Paid", { exact: true })).toBeVisible();
  });
});

test('wallet offers a high-contrast keyboard switch and restores the ticket under reduced motion',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({reducedMotion:'reduce'});
  await signInAs(page.context(),fixture.email);
  const response = await page.goto('/my-events');
  expect(response?.headers()['cache-control']).toMatch(/private.*no-store/);
  const upcoming=page.getByRole('radio',{name:'Upcoming events'});
  const past=page.getByRole('radio',{name:'Past events'});
  await expect(upcoming).toHaveCSS('color','rgb(255, 255, 255)');
  expect((await past.boundingBox())!.x).toBeGreaterThan((await upcoming.boundingBox())!.x);
  await upcoming.press('ArrowRight');
  await expect(past).toBeFocused();
  await past.press('Space');
  await expect(page.getByRole('link',{name:'Join event'})).toHaveCount(0);
  await past.press('ArrowLeft');
  await upcoming.press('Space');
  await expect(page.getByRole('link',{name:'Join event'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
