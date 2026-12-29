import { expect, it } from "vitest";
import { validateProviderPayment } from "@/server/payments/paygate";

it("accepts exactly the six PayGate buckets for pending and settled payments", () => {
	for (const status of ["pending", "paid"]) {
		const allowed = Array.from({ length: 6 }, (_, bucket) =>
			Array.from({ length: 99 }, (_, i) => bucket * 100 + i + 1)).flat();
		const accepted = [];
		for (let delta = -1; delta <= 601; delta++) {
			const result = validateProviderPayment({
				id: "example", status, requested_amount: "500.00",
				payable_amount: ((50000 + delta) / 100).toFixed(2),
			}, 500);
			if (result.ok) accepted.push(delta);
		}
		expect(accepted).toEqual(allowed);
	}
});
