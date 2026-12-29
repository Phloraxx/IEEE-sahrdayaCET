import { publicMeta } from "@/lib/public-meta";
import { PolicyPage } from "@/components/legal/PolicyPage";
import { BUSINESS_INFO } from "@/lib/business-info";

const title = "Refund & Cancellation Policy";
const path = "/refund-and-cancellation-policy";
const description = "Cancellation and refund terms for IEEE Sahrdaya event registrations.";

export const meta = () => publicMeta({
  path,
  title: `${title} | IEEE Sahrdaya Student Branch`,
  description,
});

const intro = [
  "This policy applies to registration fees paid through ieeesahrdaya.com for programmes organized by IEEE Sahrdaya Student Branch and its authorized societies. Event-specific terms displayed on an event page take precedence where they expressly differ from this general policy.",
];

const sections = [
  {
    heading: "If you cannot attend",
    paragraphs: [
      "Paid tickets are normally non-refundable if your plans change or you miss the event. Please arrange a swap or transfer with another eligible participant. Refunds for personal cancellations are at the discretion of the organising team. A request does not guarantee a refund.",
      "This policy does not limit any rights or remedies available under applicable law. The terms shown when you registered continue to apply to your booking.",
    ],
  },
  {
    heading: "How to request a swap or transfer",
    paragraphs: [
      `Before the event, email ${BUSINESS_INFO.email} from your registered address with the event name and ticket ID. Ask the other participant to email us separately to confirm their agreement. For a swap, each person should include their own ticket ID.`,
      "The organisers will check eligibility and any event restrictions. Wait for written approval and updated registration details before using a transferred ticket. Forwarding a QR code does not transfer a registration.",
    ],
  },
  {
    heading: "Event cancelled or materially changed by the organiser",
    paragraphs: [
      "If IEEE Sahrdaya Student Branch cancels a paid event and does not provide a suitable replacement or rescheduled option, the paid registration fee is eligible for a full refund.",
      "If an event is rescheduled or materially changed, registered attendees will be informed through the event's available contact channels where practicable. Refund eligibility for that change will be stated with the update.",
    ],
  },
  {
    heading: "Duplicate or payment-related issues",
    paragraphs: [
      "Duplicate successful charges, payments that are confirmed by the payment provider but cannot be matched to a valid registration, and other payment discrepancies will be reviewed against the payment and registration records. Where a refund is due, it will be returned to the original payment method where supported.",
    ],
  },
  {
    heading: "Refund timeline",
    paragraphs: [
      "Approved refunds are initiated within 7 working days. After initiation, the bank, card network, UPI app or payment provider may require additional processing time before the credit appears in the payer's account.",
      `To request a refund review, contact ${BUSINESS_INFO.email} with the event name, registration email or ticket ID, and payment reference. Never share an OTP, UPI PIN, card PIN or banking password.`,
    ],
  },
];
export default function RefundAndCancellationPolicyPage() {
  return (
    <PolicyPage
      title={title}
      path={path}
      intro={intro}
      sections={sections}
    />
  );
}
