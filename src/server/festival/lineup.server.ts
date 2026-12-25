/** Edit these six titles to match the event's sessions exactly, then review in
 * /admin/infinia. Keep this server-only. Never ship demo speakers or prices. */
// These values must stay out of browser bundles. The sales control gates the fee.
export const bookingDay = "2026-12-30";
export const passFeeINR = 1600;
export const memberFeeINR = 1400;
export const publishWorkshopSchedule: boolean = false;
export const lineup = {
  terms:
    "Each pass includes one workshop. Choose it when you register. Your choice is final. Saving a plan is not a reservation. Only a confirmed pass is valid for entry.",
  eligibility: "", // Required: paste the organiser-approved eligibility text.
  workshops: [
    { title: "", instructor: "", prerequisites: "" },
    { title: "", instructor: "", prerequisites: "" },
    { title: "", instructor: "", prerequisites: "" },
    { title: "", instructor: "", prerequisites: "" },
    { title: "", instructor: "", prerequisites: "" },
    { title: "", instructor: "", prerequisites: "" },
  ],
};
