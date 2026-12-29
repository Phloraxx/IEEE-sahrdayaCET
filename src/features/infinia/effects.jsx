import { createRoot } from "react-dom/client";
import { useState, useRef, useLayoutEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import ScrollFloat from "./ScrollFloat";
import PixelTransition from "./PixelTransition";
import Swap from "./letter-swap-forward-anim";
import Cut from "./vertical-cut-reveal";
import ScrollReveal from "./reveal";
import Decrypted from "./DecryptedText";
gsap.registerPlugin(ScrollTrigger);

export function effects({
  host,
  signal,
  schedule,
  listen,
  reduced,
  paused,
  getDay,
  MC,
  panorama,
  art,
  route,
  $,
}) {
  function quiet() {
    return reduced.matches || paused();
  }
  const roots = new Map();
  function mount(el, node) {
    if (!roots.has(el)) roots.set(el, createRoot(el));
    roots.get(el).render(node);
  }
  function College() {
    const [night, setNight] = useState(getDay() === 1);
    const ref = useRef(null);
    useLayoutEffect(() => {
      const viewHost = ref.current,
        panels = viewHost.querySelectorAll(".vista");
      let n = -1;
      function paint(p) {
        const bin = Math.round(100 * p);
        if (n === bin) return;
        n = bin;
        panels.forEach((el, i) => panorama(el.getContext("2d"), i === 1, bin / 100));
      }
      const handler = () => setNight(getDay() === 1);
      host.addEventListener("daychange", handler);
      const hook = quiet()
        ? null
        : ScrollTrigger.create({
            trigger: viewHost,
            start: "top 98%",
            end: "center 51%",
            invalidateOnRefresh: true,
            onUpdate: (v) => paint(v.progress),
            onRefresh: (v) => paint(v.progress),
          });
      paint(hook?.progress ?? 1);
      return () => {
        hook?.kill();
        host.removeEventListener("daychange", handler);
      };
    }, []);
    const view = <canvas className="vista" width="440" height="130" />;
    return (
      <div ref={ref}>
        <PixelTransition
          reduceMotion={quiet()}
          firstContent={view}
          secondContent={view}
          active={night}
          pixelColor="#d1b4ed"
          gridSize={64}
          animationStepDuration={0.29}
          randomness={0.27}
          pattern="ripple"
          pixelAnimation="grow"
          aspectRatio="auto"
        />
      </div>
    );
  }
  const labels = Array.from(host.querySelectorAll("#start nav a:not([data-pass]),footer nav a")).map((link) => [
    link,
    link.textContent,
  ]);
  const line = $("#question h2").textContent;
  const labTitle = $("#decode").textContent;
  const daysTitle = $("#daysTitle").textContent;
  $("#decode").setAttribute("aria-label", labTitle);
  function setup() {
    const staticView = quiet();
    mount($("#scene"), <College key={String(staticView)} />);
    mount(
      $("#question"),
      staticView ? (
        <h2>{line}</h2>
      ) : (
        <ScrollReveal
          splitBy="words"
          mode="scrub"
          baseRotation={0}
          baseOpacity={0.4}
          blurStrength={0.55}
          stagger={0.105}
          smoothing={0.14}
          wordAnimationEnd="center 50%"
        >
          {line}
        </ScrollReveal>
      ),
    );
    mount(
      $("#decode"),
      staticView ? (
        labTitle
      ) : (
        <Decrypted
          text={labTitle}
          animateOn="inViewHover"
          characters="aex#:+?7!*01"
          speed={42}
          sequential
          maxIterations={9}
          revealDirection="start"
          scrambleColor={MC.accent}
        />
      ),
    );
    mount(
      $("#daysTitle"),
      staticView ? (
        <h2>{daysTitle}</h2>
      ) : (
        <ScrollFloat
          splitBy="words"
          distance={43}
          stretch={1.07}
          scrollStart="top 96%"
          scrollEnd="center 72%"
          stagger={0.16}
          ease="power2.out"
          smoothing={0.09}
        >
          {daysTitle}
        </ScrollFloat>
      ),
    );
    for (let [el, text] of labels) {
      mount(
        el,
        staticView ? (
          text
        ) : (
          <Swap
            label={text}
            className="roll"
            staggerDuration={0.013}
            reverse={false}
            transition={{ type: "tween", duration: 0.29, ease: [0.22, 0.8, 0.26, 1] }}
          />
        ),
      );
    }
    const head = $("#postTitle");
    const post = () =>
      mount(
        head,
        staticView ? (
          "Your postcard."
        ) : (
          <Cut
            splitBy="words"
            containerClassName="cut"
            staggerDuration={0.095}
            transition={{ duration: 0.56, ease: [0.24, 0.9, 0.24, 1] }}
          >
            Your postcard.
          </Cut>
        ),
      );
    if (staticView) post();
    else {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting) {
            post();
            observer.disconnect();
          }
        },
        { rootMargin: "0px 0px -7%" },
      );
      observer.observe(head);
      disposers.push(() => observer.disconnect());
    }
    if (!staticView) {
      const ctx = gsap.context(() => {
        const scrub = (el, opts, trigger, start, end) =>
          gsap.to(el, {
            ...opts,
            ease: "none",
            scrollTrigger: { trigger, start, end, scrub: 0.14, invalidateOnRefresh: true },
          });
        scrub(".lead", { yPercent: -22, opacity: 0 }, "#start", "top top", "56% top");
        gsap.from("#campusTitle svg path", {
          opacity: 0,
          yPercent: 18,
          stagger: 0.055,
          ease: "power1.out",
          scrollTrigger: { trigger: "#campusTitle", start: "top 95%", end: "center 69%", scrub: 0.2 },
        });
        // Let the valley pass under Pip, then open the campus like a viewfinder.
        // Both moments follow native scroll and reverse without a pin or snap.
        scrub("#cosmos", { yPercent: 22 }, "#start", "top top", "bottom top");
        scrub("#dust", { yPercent: 9 }, "#start", "top top", "bottom top");
        gsap
          .timeline({
            scrollTrigger: {
              trigger: "#arrival",
              start: "top 99%",
              end: "center 71%",
              scrub: 0.26,
              invalidateOnRefresh: true,
            },
            defaults: { duration: 1, ease: "power2.out" },
          })
          .fromTo("#scene", { clipPath: "inset(0% 32% 0% 32%)" }, { clipPath: "inset(0% 0% 0% 0%)" }, 0)
          .fromTo("#scene > div", { scale: 1.17, transformOrigin: "50% 70%" }, { scale: 1 }, 0);
        gsap.from("#campus > p", {
          y: 18,
          ease: "power1.out",
          scrollTrigger: { trigger: "#campusTitle", start: "top 82%", end: "center 51%", scrub: 0.18 },
        });
        scrub("#lab", { scale: 0.86, opacity: 0.62 }, "#workshop", "center 26%", "bottom top");
        // Keep controls stationary: just ease in the cabinet and the heading.
        gsap.from("#arcade .cab", {
          y: 28, opacity: .7, ease: "power2.out",
          scrollTrigger: { trigger: "#arcade .cab", start: "top 100%", end: "top 77%", scrub: .24 },
        });
        gsap.from("#gameTitle", {
          y: 18, ease: "power1.out",
          scrollTrigger: { trigger: "#gameTitle", start: "top 98%", end: "top 74%", scrub: .18 },
        });
        scrub("#show", { yPercent: 10 }, "#live", "center center", "bottom top");
      }, host);
      disposers.push(() => ctx.revert());
    }
    schedule(() => schedule(() => ScrollTrigger.refresh()));
  }
  const disposers = [];
  function reset() {
    disposers.splice(0).forEach((f) => f());
    setup();
  }
  setup();
  listen(reduced, "change", reset);
  $("#motion").addEventListener("click", reset);
  document.fonts.ready.then(() => {
    if (!signal.aborted) ScrollTrigger.refresh();
  });
  const ticket = $(".routeArt");
  ticket.addEventListener("pointermove", (e) => {
    if (quiet() || e.pointerType !== "mouse") return;
    let r = ticket.getBoundingClientRect();
    art.style.transform = `perspective(900px) rotateX(${(0.5 - (e.clientY - r.top) / r.height) * 12}deg) rotateY(${((e.clientX - r.left) / r.width - 0.5) * 15}deg)`;
  });
  ticket.addEventListener("pointerleave", () => (art.style.transform = ""));
  route.addEventListener("close", () => (art.style.transform = ""));

  signal.addEventListener(
    "abort",
    () => {
      disposers.splice(0).forEach((f) => f());
      queueMicrotask(() => {
        for (const root of roots.values()) root.unmount();
        roots.clear();
      });
    },
    { once: true },
  );
}
