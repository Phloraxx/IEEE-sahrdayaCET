import { publicMeta } from "@/lib/public-meta";
import { PolicyPage } from "@/components/legal/PolicyPage";
import { BUSINESS_INFO, EVENT_SERVICE_DESCRIPTION } from "@/lib/business-info";

const title = "Terms & Conditions";
const path = "/terms-and-conditions";
const description = "Terms governing use of the IEEE Sahrdaya website and event-registration services.";

export const meta = () => publicMeta({
  path,
  title: `${title} | IEEE Sahrdaya Student Branch`,
  description,
});

const intro = [
  `${BUSINESS_INFO.name} operates this official website for its faculty-supervised programmes at Sahrdaya College of Engineering and Technology. By using the website or registering for an event, you agree to these terms and the policies linked from the website footer.`,
  EVENT_SERVICE_DESCRIPTION,
];

const sections = [
  {
    heading: "Event information and registration",
    items: [
      "You must provide accurate registration and contact information. Event eligibility requirements, capacity limits and registration deadlines shown on the event page form part of that event's registration terms.",
      "A registration is confirmed only when the website records it as confirmed. Paid registrations here require successful payment verification. For external registration forms, follow the linked organizer’s instructions.",
      "Only the registered attendee may use a ticket. If you cannot attend, request a swap or transfer to an eligible participant under the Refund & Cancellation Policy. Organisers must approve the change before anyone else can use the ticket. Refunds for personal cancellations are discretionary.",
    ],
  },
  {
    heading: "Registration fees and payment",
    items: [
      "Programme fees are shown in Indian Rupees (INR) on the website. A listing marked Free has no registration fee.",
      "We apply eligible discounts before checkout. For UPI payments, checkout shows gateway fees (inclusive of GST) and the exact total. This includes a variable amount used to match the payment to your registration. Review the exact total before paying and pay that amount once.",
      "Payments may be processed by third-party payment providers. We do not ask you to disclose an OTP, UPI PIN, card PIN or banking password to IEEE Sahrdaya support.",
    ],
  },
  {
    heading: "Event changes and conduct",
    items: [
      "Organisers may update an event's schedule, venue, speaker, format, capacity or programme when reasonably necessary. Material changes will be reflected on the event page and communicated through available event channels where practicable.",
      "Attendees must follow applicable campus rules, event instructions and reasonable directions from organisers. Access may be refused for unsafe, abusive, fraudulent or disruptive conduct.",
    ],
  },
  {
    heading: "Cancellations, delivery and refunds",
    paragraphs: [
      "Electronic ticket/registration delivery is governed by the Shipping & Delivery Policy. Cancellations and refunds are governed by the Refund & Cancellation Policy and any event-specific terms displayed before registration.",
    ],
  },
  {
    heading: "Website use and third-party services",
    paragraphs: [
      "You may not misuse the website, attempt unauthorised access, interfere with payment or registration records, impersonate another attendee, or use the website for unlawful purposes.",
      "The website may link to IEEE, the college, payment providers and other third-party services. Those services are governed by their own terms and privacy policies.",
    ],
  },
  {
    heading: "Contact and governing law",
    paragraphs: [
      `Questions about these terms may be sent to ${BUSINESS_INFO.email} or to ${BUSINESS_INFO.address}.`,
      "These terms are governed by the laws applicable in India. You may use any dispute resolution forum available to you under applicable law.",
    ],
  },
];

export default function TermsAndConditionsPage() {
  return <PolicyPage title={title} path={path} intro={intro} sections={sections} />;
}
