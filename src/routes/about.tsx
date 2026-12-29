import { Link } from "react-router";
import { publicMeta } from "@/lib/public-meta";
import { PolicyPage } from "@/components/legal/PolicyPage";
import { BRANCH_IDENTITY, BUSINESS_INFO, EVENT_SERVICE_DESCRIPTION } from "@/lib/business-info";

const title = "About Us";
const path = "/about";
const description = "Meet the IEEE Sahrdaya Student Branch in Kodakara. Learn how students and faculty run technical programmes, support participation and lead IEEE societies.";

export const meta = () => publicMeta({
  path,
  title: `${title} | IEEE Sahrdaya Student Branch`,
  description,
});

const intro = [BRANCH_IDENTITY];
const sections = [
  {
    id: "highlights",
    heading: "Branch highlights",
    paragraphs: [
      "Students build practical skills through hands-on workshops and faculty-guided projects. Seminars and conferences bring students into conversation with engineers and researchers about innovation and professional development.",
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
    id: "membership",
    heading: "How to join IEEE and its technical societies",
    extra: <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
      <a className="inline-flex min-h-11 items-center rounded-xl bg-ieee-blue px-4 text-white" target="_blank" rel="noopener noreferrer" href="https://www.ieee.org/membership/join/index.html">Join at IEEE.org ↗</a>
      <Link viewTransition className="inline-flex min-h-11 items-center text-ieee-blue" to="/societies">Explore societies →</Link>
    </div>,
    paragraphs: [
      "Create an IEEE account at ieee.org and choose student membership. Enter your college and degree details, then review the dues shown for India before you pay.",
      "Choose technical societies that match your interests and check each society’s fees before adding it. Keep your membership number and contact ieee@sahrdaya.ac.in to connect with the Sahrdaya Student Branch.",
      "Registering for a branch event does not create an IEEE membership.",
    ],
  },
  {
    id: "campus",
    heading: "Our campus",
    extra: <div className="overflow-hidden rounded-2xl border border-sky-100 bg-sky-50">
      <div aria-hidden="true" className="branch-skyline" />
      <div className="bg-white p-5 text-sm leading-6"><p>Use the map for the campus location. Check your event ticket for the room. For step-free access or help on arrival, contact the branch before travelling.</p>
      <div className="mt-3 flex flex-wrap gap-x-6 font-semibold text-ieee-blue"><a href={BUSINESS_INFO.mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center">Open campus map ↗</a><Link to="/contact" viewTransition className="inline-flex min-h-11 items-center">Ask for directions →</Link></div></div>
    </div>,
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
