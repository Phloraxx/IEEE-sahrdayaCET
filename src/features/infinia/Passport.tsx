import { useState, useEffect } from "react";
import { Orbit, Gamepad2, Sparkles, Navigation, Download } from "lucide-react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "framer-motion";

// No registration identifier or QR on the postcard, in a URL or in local storage.
type Pass = {
  checkedIn: boolean;
  credit: boolean;
  finished: boolean;
  title?: string;
  starts?: string;
  ends?: string;
};
const stamps = [
  { name: "Planner", destination: "/infinia#days", Icon: Orbit },
  { name: "Navigator", destination: "/infinia#campus", Icon: Navigation },
  { name: "Dark Room", destination: "/infinia#labnight", Icon: Gamepad2 },
  { name: "Star Catch", destination: "/infinia#arcade", Icon: Sparkles },
];
function souvenirs() {
  try {
    const { ids, stamps } = JSON.parse(
      localStorage.getItem("ieee-infinia-3-flight-v2") ||
        localStorage.getItem("ieee-infinia-3-flight-v1") ||
        "{}",
    );
    return [
      !!ids?.length,
      localStorage.getItem("infinia-3-navigator") === "1",
      !!stamps?.includes("room"),
      !!stamps?.includes("stars"),
    ];
  } catch {
    return [];
  }
}
export function Passport({
  checkedIn,
  credit,
  finished,
  starts,
  ends,
  title,
}: Pass) {
  const [earned, setEarned] = useState<boolean[]>([]);
  const [now, setNow] = useState(0);
  const [notice, setNotice] = useState("");
  const reduced = useReducedMotion();
  useEffect(() => {
    const sync = () => {
      setEarned(souvenirs());
      setNow(Date.now());
    };
    sync();
    const timer = setInterval(() => setNow(Date.now()), 30000);
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
      clearInterval(timer);
    };
  }, []);
  const until = starts ? Math.ceil((Date.parse(starts) - now) / 60000) : null;
  const hint = finished
    ? "Check your attendance below. Something missing? Contact the organisers."
    : !now || until === null
      ? "Keep your pass handy for check-in."
      : until <= 0 && ends && Date.parse(ends) > now
        ? `${title} is happening now. Check the room on your pass.`
        : until > 0 && until <= 60
          ? `Your workshop starts in ${until} min. Time to find your room.`
          : checkedIn
            ? "You’re checked in. Try a game between sessions."
            : "Check what to bring, then find your room on the campus map.";
  const count = earned.filter(Boolean).length;
  async function download() {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1350;
      const c = canvas.getContext("2d")!;
      const bg = c.createLinearGradient(0, 0, 0, 1350);
      bg.addColorStop(0, "#08070d");
      bg.addColorStop(0.67, "#332351");
      bg.addColorStop(1, "#100d19");
      c.fillStyle = bg;
      c.fillRect(0, 0, 1080, 1350);
      c.fillStyle = "#ae95d4";
      for (let i = 1; i <= 137; i++)
        c.fillRect((i * 431) % 1080, (i * i * 7) % 1349, 3, 3);
      const p = new Image();
      p.src = "/media/infinia/3/pip.png";
      await p.decode();
      c.imageSmoothingEnabled = false;
      c.drawImage(p, 420, 110, 234, 306);
      c.textAlign = "center";
      const line = (
        text: string,
        y: number,
        size: number,
        color = "#f4edff",
      ) => {
        c.fillStyle = color;
        c.font = `500 ${size}px "Space Grotesk",sans-serif`;
        c.fillText(text, 540, y, 948);
      };
      line("INFINIA 3.0   /   16–17 JAN 2027", 530, 38, "#d6c3ff");
      line("My flight log.", 680, 110);
      line(`${count} / 4 stamps`, 800, 56, "#ffd5ab");
      line(
        stamps
          .filter((_, i) => earned[i])
          .map((s) => s.name)
          .join("   ·   ") || "Sahrdaya · Kodakara",
        915,
        40,
      );
      if (credit && title) line(`Workshop  ·  ${title}`, 1040, 44, "#d6c3ff");
      line("IEEE SAHRDAYA     ✦     SOUVENIR", 1250, 32, "#dfc6fd");
      const a = document.createElement("a");
      a.download = "INFINIA-flight-log.png";
      a.href = canvas.toDataURL();
      a.click();
      setNotice("Saved a souvenir without your name, ticket or QR.");
    } catch {
      setNotice("Could not save your image. Please try again.");
    }
  }
  return (
    <section className="pip-log">
      <div className="pip-hint">
        <motion.img
          src="/media/infinia/3/pip.png"
          width={39}
          height={51}
          alt="Pip"
          animate={reduced ? {} : { y: [0, -5, 0] }}
          transition={{ duration: 1.6, repeat: 1 }}
        />
        <p>{hint}</p>
      </div>
      <h2 className="pass-label">Official attendance</h2>
      <p>
        Festival · {checkedIn ? "Checked in" : "Not recorded"} <br />
        Workshop · {credit ? "Recorded" : "Not recorded"}
      </p>
      <h2 className="pass-label">Festival passport · {count}/4</h2>
      <div className="pip-stamps">
        {stamps.map(({ name, destination, Icon }, i) => (
          <Link key={name} to={destination} data-earned={!!earned[i]}>
            <Icon size={24} />
            <span>{name}</span>
            <small>{earned[i] ? "Collected" : "Explore ↗"}</small>
          </Link>
        ))}
      </div>
      <p className="text-sm">
        Save a plan, pick a building and win both games. Stamps stay on this
        device and don’t count as attendance.
      </p>
      {finished && (
        <>
          <button
            type="button"
            className="festival-action mt-4"
            onClick={download}
          >
            <Download size={17} /> Save my recap
          </button>
          <p className="text-sm">
            Includes your attended workshop title, never your QR.
          </p>
          <p role="status">{notice}</p>
        </>
      )}
    </section>
  );
}
