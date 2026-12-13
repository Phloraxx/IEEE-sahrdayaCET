import { expect, test } from "@playwright/test";
import { fixtures, requireFixture } from "./support/fixtures";

test.describe("event detail programme", () => {
  test("event detail inherits the programme visual system", async ({ page }) => {
    await page.goto("/events");
    const eventLink = page.locator('a[href^="/events/"]:not([href="/events/"])').first();
    await expect(eventLink).toBeVisible();
    const href = await eventLink.getAttribute("href");
    expect(href).toBeTruthy();

    const response = await page.goto(href!);
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByTestId("event-programme-hero")).toBeVisible();
    await expect(page.getByText("About the event", { exact: true })).toBeVisible();
  });

  test("event detail remains overflow-free on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/events");
    const href = await page.locator('a[href^="/events/"]:not([href="/events/"])').first().getAttribute("href");
    expect(href).toBeTruthy();
    await page.goto(href!);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
  test("shows public audience, member pricing and preparation guidance", async ({ page }) => {
    // The slug is a seeded fixture now, not an environment variable: the page
    // cannot be checked against a machine that happened to export one.
    const { guidanceSlug } = fixtures();
    await page.goto(`/events/${requireFixture(guidanceSlug, "the guidance event slug")}`);
    const guidance = page.getByTestId("event-attendee-guidance");
    await expect(guidance).toBeVisible();
    await expect(guidance.getByText("Semesters: S7")).toBeVisible();
    await expect(guidance.getByText(/Computer Science & Engineering/)).toBeVisible();
    await expect(guidance.getByRole("heading", { name: "₹160" })).toBeVisible();
    await expect(guidance.getByText(/20% off the regular ₹200 fee/)).toBeVisible();
    await expect(guidance.getByText("Bring a charged laptop")).toBeVisible();
    await expect(guidance.getByText("Install VS Code beforehand")).toBeVisible();
    await expect(guidance.getByText("Report to the lab 15 minutes early.")).toBeVisible();
  });

});

test("published offers match participation fees and disappear after completion", async ({ page }) => {
  const { paid, completed } = fixtures().events;
  if (!paid || !completed) throw new Error("Missing paid or completed programme fixture");
  for (const event of [paid, completed]) {
    await page.goto(`/events/${event.slug}`);
    const documents = await page.locator('script[type="application/ld+json"]').allTextContents();
    const schema = documents.map(text => JSON.parse(text)).find(item => item["@type"] === "Event");
    expect(schema.eventStatus).toBe("https://schema.org/EventScheduled");
    await expect(page.getByRole("main")).toContainText(schema.organizer.name);
    if (event === completed) {
      expect(schema.offers).toBeUndefined();
    } else {
      expect(schema.offers.priceCurrency).toBe("INR");
      expect(schema.offers.url).toContain(`/register/${event.id}`);
      await expect(page.getByRole("main")).toContainText(`₹${schema.offers.price} INR`);
    }
  }
});

test.describe("registration information before sign-in", () => {
  test.use({ javaScriptEnabled: false });

  test("exposes fee scope, confirmation and policy links without hydration", async ({ page }) => {
    const paid = requireFixture(fixtures().events.paid, "the paid event");
    await page.goto(`/register/${paid.id}`);
    const main = page.getByRole("main");
    await expect(main).toContainText("Registration fee (INR)");
    await expect(main).toContainText("Paid registrations require payment verification");
    const policies = main.getByRole("navigation", { name: "Registration policies and support" });
    for (const path of ["terms-and-conditions", "privacy-policy", "shipping-and-delivery-policy", "refund-and-cancellation-policy", "contact"]) {
      await expect(policies.locator(`a[href="/${path}"]`)).toBeVisible();
    }
  });
});
