import { getFlagship, type FlagshipImage } from "@/lib/flagships";

// Update on significant changes to the festival preview, never on each request.
export const INFINIA_LAST_MODIFIED = "2026-12-20";
export const INFINIA_DESCRIPTION = "Explore INFINIA 3.0, IEEE Sahrdaya’s two-day tech festival in Kodakara, Thrissur, Kerala. Preview hands-on workshops, project exhibits and performances.";

// Historical figures and media mapping: docs/infinia-showcase-20261004.md.
export const INFINIA = getFlagship("infinia")!;
export const INFINIA_STATS = [
  { value: "400+", label: "Participants" },
  { value: "70", label: "Volunteers" },
  { value: "15", label: "Professional speakers" },
  { value: "10+", label: "Industry collaborations" },
];
const workshopPhoto = (name: string, alt: string, caption: string): FlagshipImage => ({
  src: `/media/infinia/2025-${name}-workshop.webp`, alt, caption: `${caption} · 2025`, width: 1600, height: 1067,
});
export const INFINIA_WORKSHOPS = [
  { name: "AEGIS", topic: "Agentic AI", host: "Muhammed Nisham · Soft Served Web", count: 63, poster: "aegis",
    photo: workshopPhoto("aegis", "Students taking part in the AEGIS workshop", "AEGIS · Agentic AI workshop"),
    text: "Agentic AI architectures, orchestration and multi-agent workflows.",
    detail: "Chained requests, single-agent orchestration and multi-agent teams led into a practical discussion of secure, structured agent design." },
  { name: "UIXOR", topic: "UI & UX design", host: "Lakshmi K P & Toshi Panwalker", count: 61, poster: "uixor",
    photo: workshopPhoto("uixor", "Students working at computers during the UIXOR design workshop", "UIXOR · Design workshop"),
    text: "User interviews, app flows and wireframes built in Figma.",
    detail: "Students mapped shopping-app flows in Figma, built wireframes and used team interviews to design a college companion app." },
  { name: "HOVERX", topic: "Drone technology", host: "Team SpinX", count: 52, poster: "hoverx",
    photo: workshopPhoto("hoverx", "Students examining drone components together at a workshop table", "HOVERX · Working with drone components"),
    text: "Drone components, quadcopter dynamics and a flying demonstration.",
    detail: "UAV fundamentals, quadcopter dynamics and drone components connected to a live flying demonstration led by the SpinX team." },
  { name: "QBIT", topic: "FPGA & digital design", host: "Sreejeesh Sreedharan · NIELIT", count: 40, poster: "qbit",
    photo: workshopPhoto("qbit", "Students participating in the QBIT FPGA workshop", "QBIT · Digital design workshop"),
    text: "Verilog and digital circuits implemented on a Basys 3 FPGA board.",
    detail: "Verilog and FPGA architecture became hands-on examples: multiplexers and a magnitude comparator implemented on a Basys 3 board." },
  { name: "IONIX", topic: "Electric vehicles", host: "Sunil Jacob & Sajeesh · Hyundai", count: 53, poster: "ionix",
    photo: workshopPhoto("ionix", "Students looking under the open bonnet during Hyundai’s electric-vehicle demonstration", "IONIX · Hyundai vehicle demonstration"),
    text: "EV architecture, charging and a live Hyundai vehicle demonstration.",
    detail: "EV fundamentals, charging and vehicle architecture were paired with a live Hyundai electric-car demonstration." },
  { name: "AXIOM", topic: "Biomedical diagnostics", host: "Jasmine Francis & Dil Sabu · Agappe Diagnostics", count: 30, poster: "axiom",
    photo: workshopPhoto("axiom", "Students attending the Agappe biomedical diagnostics workshop beside laboratory instruments", "AXIOM · Biomedical diagnostics workshop"),
    text: "Diagnostic instruments, analytical principles and their internal components.",
    detail: "Analytical principles met real instruments and their internal components, connecting biotechnology to the practice of modern diagnostics." },
];
export const INFINIA_EVENING: FlagshipImage = {
  src: "/media/infinia/2025-evening-photo.webp",
  alt: "Students gathered on the Infinia 2.0 stage beneath blue lights",
  caption: "On stage at Infinia 2.0 · 2025", width: 2400, height: 1600,
};

export function infiniaPoster(name: string, caption: string): FlagshipImage {
  const small = name === "healthcare";
  return { src: `/media/infinia/2025-${name}-poster.webp`, alt: `Archived Infinia 2.0 poster: ${caption}`, caption,
    width: small ? 640 : name === "uixor" ? 978 : 1000, height: small ? 800 : name === "uixor" ? 1222 : 1250 };
}
export const INFINIA_POSTERS = [
  infiniaPoster("identity", "Beyond imagination, beyond technology"),
  infiniaPoster("panel", "Future-proof skills · Panel discussion"),
  infiniaPoster("healthcare", "AI in healthcare · Cijo Chacko"),
  infiniaPoster("expo", "Robotics expo"),
  infiniaPoster("wearables", "Wearable technology · Fashion show"),
  infiniaPoster("concert", "GLIVE & Eagle Gaming · Cultural night"),
];
const photo = (name: string, alt: string, caption: string): FlagshipImage => ({
  src: `/media/infinia/2025-${name}-photo.webp`, alt, caption: `${caption  } · 2025`, width: 1200, height: 800,
});
export const INFINIA_PHOTOS = [
  photo("opening", "Guests lighting the ceremonial lamp on the Infinia 2.0 stage", "The opening ceremony"),
  photo("panel", "Industry and academic speakers in conversation on the Infinia 2.0 stage", "The future-proof skills panel"),
  photo("aegis", "Students gathered with their workshop group in a computer lab", "AEGIS · Agentic AI"),
  ...INFINIA.editions[0]!.gallery,
  photo("drones", "Drones and electronic components arranged on a demonstration table", "HOVERX · Inside the technology"),
  photo("fpga", "Students listening to an instructor during the FPGA workshop", "QBIT · Digital design in practice"),
  photo("closing", "The Infinia 2.0 community gathered beneath the event sign", "The closing ceremony"),
];
export const INFINIA_PANEL = [
  ["Vinil Vijayan", "Project Manager · UST"],
  ["Cijo Chacko", "Clinical Science Specialist · Philips R&D"],
  ["Sreekanth N S", "Associate Professor · Kannur University"],
  ["Anjali Prasad", "Technical Lead & Talent Development Leader"],
  ["Dr. Mini Ulanat", "IEEE Computer Society · Region 10"],
];

export const INFINIA_2024_PHOTOS: FlagshipImage[] = [
  ...INFINIA.editions[1]!.gallery,
  { src: "/media/infinia/2024-rpa-conversation.webp", alt: "Students and a workshop host standing together in a classroom", caption: "RPA-Forge · A shared workshop moment, 2024", width: 1200, height: 800 },
  { src: "/media/infinia/2024-rpa-community.webp", alt: "The RPA-Forge workshop group gathered outside a campus building", caption: "RPA-Forge · The workshop community, 2024", width: 1200, height: 800 },
  { src: "/media/infinia/2024-robotics-workshop.webp", alt: "Students working together with electronic components in a robotics lab", caption: "Robolve · Robotics at the workbench, 2024", width: 1200, height: 800 },
];
