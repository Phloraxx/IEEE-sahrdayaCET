import { useEffect, useRef, useState } from "react";
import "./new-year.css";

const sessionKey = "sahrdaya:pip-2027";
let played = false;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function burst(sky: HTMLElement, x: number, y: number) {
  if (reduced() || sky.childElementCount > 12) return;
  const group = document.createElement("div");
  group.style.cssText = `position:absolute;left:${x}px;top:${y}px`;
  const colors = ["#00629b", "#8040ec", "#ec386a", "#00a9bb", "#ff9010"];
  const color = Math.floor(Math.random() * colors.length);
  const size = sky.clientWidth < 600 ? 3 : 4;
  for (let i = 0; i < 20; i++) {
    const angle = i * Math.PI / 10 + color;
    const dx = Math.round(Math.cos(angle) * 4) * size;
    const dy = Math.round(Math.sin(angle) * 4) * size;
    const pixel = document.createElement("i");
    pixel.style.cssText = `position:absolute;width:${size}px;height:${size}px;
      color:${colors[(color + Number(i % 3 === 0)) % colors.length]};
      background:currentColor;box-shadow:${-dx}px ${-dy}px,${-2*dx}px ${-2*dy}px`;
    group.append(pixel);
    const distance = i % 2 ? 4 : 6;
    pixel.animate([
      { transform: "scale(0)" },
      { transform: `translate(${dx*distance}px,${dy*distance}px)`, opacity: 1, offset: .55 },
      { transform: `translate(${dx*(distance+1)}px,${dy*(distance+1)+32}px)`, opacity: 0 }
    ], { duration: 1100, easing: "steps(18)", fill: "forwards" });
  }
  sky.append(group);
  group.animate({ opacity: [1, 1] }, 1100).onfinish = () => group.remove();
}

function show(sky: HTMLElement, count: number) {
  let i = 0;
  const timer = window.setInterval(() => {
    burst(sky, sky.clientWidth * (i % 2 ? .86 : .14) + Math.random()*60-30,
      sky.clientHeight * (.16 + Math.random() * .48));
    if (++i === count || !sky.isConnected) clearInterval(timer);
  }, 115);
  return timer;
}

export default function NewYear() {
  const layer = useRef<HTMLDivElement>(null);
  const finale = useRef<number>(undefined);
  const [intro] = useState(() => {
    try { return !played && !sessionStorage.getItem(sessionKey); }
    catch { return !played; }
  });
  const [invite, setInvite] = useState(false);
  const [taps, setTaps] = useState(0);

  useEffect(() => {
    const sky = layer.current!;
    const hero = sky.closest("section")!;
    const click = (event: MouseEvent) => {
      if ((event.target as Element).closest("a,button") || !sky.clientWidth) return;
      const rect = sky.getBoundingClientRect();
      burst(sky, event.clientX - rect.left, event.clientY - rect.top);
    };
    hero.addEventListener("click", click);
    played = true;
    try { sessionStorage.setItem(sessionKey, "1"); } catch { /* Storage blocked. */ }
    let timer: number;
    const launch = window.setTimeout(() => {
      if (intro && !reduced() && sky.clientWidth) timer = show(sky, 8);
    }, 3500);
    const message = window.setTimeout(() => setInvite(true), intro ? 9800 : 5500);
    return () => {
      hero.removeEventListener("click", click);
      clearTimeout(launch);
      clearTimeout(message);
      clearInterval(timer);
      clearInterval(finale.current);
    };
  }, [intro]);

  function flip() {
    setTaps(taps + 1);
    if ((taps + 1) % 7 === 0 && !reduced()) {
      clearInterval(finale.current);
      finale.current = show(layer.current!, 21);
    }
  }

  return (
    <div className={`ny-sky${intro ? " ny-intro" : ""}`}>
      <div ref={layer} aria-hidden="true" />
      <div className="ny-party">
        <button type="button" onClick={flip} aria-label="Make Pip do a backflip" title="Tap Pip!">
          <img key={taps} className={taps ? "ny-flip" : ""} src="/media/infinia/3/pip.png" alt="" />
          <span aria-hidden="true" className="ny-flag font-pixel">2027</span>
        </button>
        <div className="ny-date font-pixel" aria-hidden="true">202<span>7</span>{intro && <i>6</i>}</div>
        <a href="/infinia" className="ny-bubble">
          {invite ? <>See you at <b>INFINIA</b><br />on Jan 16! ↗</> : <>Happy New Year,<br /><b>Sahrdaya!</b></>}
        </a>
      </div>
    </div>
  );
}