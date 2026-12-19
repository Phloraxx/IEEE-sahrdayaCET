import { useRef, useState, type PointerEvent } from "react";
// Downsample once per hover, not on every pointer movement. Mask the tiny
// pixel buffer over the actual image, including transparent letterboxing.
export function Poster({ src, label }: { src?: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  function sample(e: PointerEvent<HTMLImageElement>) {
    const img = e.currentTarget,
      c = canvas.current;
    if (
      !c ||
      !img.naturalWidth ||
      e.pointerType === "touch" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const box = img.getBoundingClientRect();
    if (c.dataset.ready !== src) {
      c.width = Math.max(1, Math.round(box.width / 6));
      c.height = Math.max(1, Math.round(box.height / 6));
      const scale = Math.min(
        c.width / img.naturalWidth,
        c.height / img.naturalHeight,
      );
      const w = img.naturalWidth * scale,
        h = img.naturalHeight * scale;
      c.getContext("2d")?.drawImage(
        img,
        (c.width - w) / 2,
        (c.height - h) / 2,
        w,
        h,
      );
      c.dataset.ready = src;
    }
    c.style.maskImage = `radial-gradient(circle at ${e.clientX - box.x}px ${e.clientY - box.y}px,black,transparent 34%)`;
    c.getAnimations().forEach((a) => a.cancel());
    c.animate([{ opacity: 0.8 }, { opacity: 0 }], {
      duration: 520,
      easing: "ease-out",
    });
  }
  return (
    <div className="ev-art">
      {src && !failed ? (
        <>
          <img
            loading="lazy"
            src={src}
            alt=""
            onPointerMove={sample}
            onError={() => setFailed(true)}
          />
          <canvas ref={canvas} aria-hidden="true" />
        </>
      ) : (
        <span aria-hidden="true">{label}</span>
      )}
    </div>
  );
}
