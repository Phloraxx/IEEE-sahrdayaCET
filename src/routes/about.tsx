import { PolicyPage } from "@/components/legal/PolicyPage";
import { APP_URL } from "@/lib/constants";
import { BRANCH_IDENTITY, BUSINESS_INFO, EVENT_SERVICE_DESCRIPTION } from "@/lib/business-info";

const title = "About Us";
const path = "/about";
const description = BRANCH_IDENTITY;

export const meta = () => [
  { title: `${title} | IEEE Sahrdaya Student Branch` },
  { name: "description", content: description },
  { property: "og:title", content: `${title} | IEEE Sahrdaya Student Branch` },
  { property: "og:description", content: description },
  { property: "og:url", content: `${APP_URL}${path}` },
  { property: "og:image", content: `${APP_URL}/og.png` },
  { name: "twitter:card", content: "summary_large_image" },
  { name: "twitter:title", content: `${title} | IEEE Sahrdaya Student Branch` },
  { name: "twitter:description", content: description },
  { name: "twitter:image", content: `${APP_URL}/og.png` },
];

const intro = [BRANCH_IDENTITY];
const sections = [
  {
    heading: "Engineering education in practice",
    paragraphs: [
      "Students build practical skills through workshops, technical competitions and hackathons. Seminars and conferences bring students into conversation with engineers and researchers about innovation and professional development.",
      "At INFINIA 2.0, students designed a campus app in Figma, worked with Verilog on an FPGA board and explored electric vehicles through a live industry demonstration.",
    ],
  },
  {
    heading: "Student leadership and faculty supervision",
    paragraphs: [
      "Our student executive committee works with the Branch Counselor and faculty to plan programmes. IEEE technical societies and affinity groups, including Women in Engineering, give students opportunities to lead sessions, collaborate and learn from peers.",
    ],
  },
  {
    heading: "Participation and registration",
    paragraphs: [
      EVENT_SERVICE_DESCRIPTION,
      "This official website supports registration, fee collection, attendance and certificate verification. For registrations here, check My events for confirmation and your QR admission ticket. Paid registrations require payment verification. Some programmes link to an external form with its own instructions.",
      "Only authorized organizers can publish programmes. This is not a third-party marketplace: independent sellers cannot list events or resell tickets here.",
    ],
  },
  {
    heading: "Our campus",
    paragraphs: [BUSINESS_INFO.address],
  },
  {
    heading: "Contact",
    paragraphs: [
      `For event registration, payment or website queries, contact ${BUSINESS_INFO.email} or ${BUSINESS_INFO.phoneDisplay} (${BUSINESS_INFO.contactPerson}, ${BUSINESS_INFO.contactRole}).`,
    ],
  },
];
export default function AboutPage() {
  return (
    <PolicyPage
      title={title}
      path={path}
      intro={intro}
      sections={sections}
    />
  );
}
