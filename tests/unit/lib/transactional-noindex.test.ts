import { describe, expect, it } from "vitest";

import { headers as paymentHeaders, meta as paymentMeta } from "@/routes/payment.$registrationId";
import { headers as ticketHeaders, meta as ticketMeta } from "@/routes/ticket.$ticketId";
import { loader as robotsLoader } from "@/routes/robots";

function robotsContent(entries: ReturnType<typeof paymentMeta>): string {
	const robots = entries.find((entry) => "name" in entry && entry.name === "robots");
	return robots && "content" in robots ? String(robots.content) : "";
}

function xRobotsTag(headersExport: (args: { parentHeaders: Headers }) => Headers): string {
	return headersExport({ parentHeaders: new Headers() }).get("X-Robots-Tag") ?? "";
}

describe("transactional capability pages are noindex", () => {
	it("payment page emits noindex meta and X-Robots-Tag", () => {
		expect(robotsContent(paymentMeta())).toContain("noindex");
		expect(robotsContent(paymentMeta())).toContain("nofollow");
		expect(xRobotsTag(paymentHeaders)).toContain("noindex");
	});

	it("ticket page emits noindex meta and X-Robots-Tag", () => {
		expect(robotsContent(ticketMeta())).toContain("noindex");
		expect(robotsContent(ticketMeta())).toContain("nofollow");
		expect(xRobotsTag(ticketHeaders)).toContain("noindex");
	});

	it("production robots.txt disallows /payment/ as well as /ticket/", async () => {
		const previous = process.env.DEPLOY_ENV;
		process.env.DEPLOY_ENV = "production";
		try {
			const response = await robotsLoader();
			const body = await response.text();
			expect(body).toContain("Disallow: /payment/");
			expect(body).toContain("Disallow: /ticket/");
		} finally {
			if (previous === undefined) delete process.env.DEPLOY_ENV;
			else process.env.DEPLOY_ENV = previous;
		}
	});
});
