import { useEffect, useRef } from "react";

import { useHydratedReducedMotion } from "@/lib/use-hydrated-reduced-motion";

// A depth grid of individual square samples. Compressing rows at the crests
// makes the wave shade itself without WebGL, textures or a video download.
export function Signal() {
  const ref = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const reduced = useHydratedReducedMotion();

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let width = 0,
      height = 0,
      frame = 0,
      last = 0,
      visible = false;
    let pointer = -1,
      strength = 0;
    const move = (e: PointerEvent) => {
      pointer = e.offsetX / width;
    };
    const leave = () => {
      pointer = -1;
    };
    function paint(c: CanvasRenderingContext2D) {
      c.clearRect(0, 0, width, height);
      const t = phase.current;
      const mobile = width < 700;
      const pitch = Math.max(6.5, Math.min(width / 155, 11));
      const rows = Math.round(height / (mobile ? 11 : 7));
      strength += (Number(pointer >= 0) - strength) * 0.09;
      for (let j = 0; j <= rows; j++) {
        const z = j / rows;
        const step = pitch * (0.68 + z * 0.56);
        const size = step * (0.31 + 0.39 * z);
        c.fillStyle = `rgba(0,71,255,${0.25 + 0.75 * z})`;
        for (let x = ((j * step * 0.31) % step) - step; x < width; x += step) {
          const u = x / width;
          const sample = mobile ? 0.19 + u * 0.62 : u;
          const a = sample * 7.8 - z * (mobile ? 2.6 : 3.4) + t;
          const ridge =
            0.245 * Math.sin(a) +
            0.09 * Math.cos(sample * 12 + z * 4 - t * 0.63);
          const ripple = Math.max(0, 1 - Math.abs(u - pointer) * 5);
          const y =
            height *
            (0.48 +
              (z - 0.5) * 0.34 +
              ridge -
              0.1 * ripple * ripple * strength);
          c.fillRect(Math.round(x), Math.round(y), size, size);
        }
      }
    }
    const loop = (now: number) => {
      if (!visible || reduced) return;
      if (now - last > 32) {
        phase.current += Math.min(now - last, 60) * 0.00042;
        last = now;
        paint(ctx);
      }
      frame = requestAnimationFrame(loop);
    };
    const resize = new ResizeObserver(() => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.scale(ratio, ratio);
      paint(ctx);
    });
    const viewport = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      cancelAnimationFrame(frame);
      loop(performance.now());
    });
    resize.observe(canvas);
    viewport.observe(canvas);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      viewport.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
    };
  }, [reduced]);
  return (
    <div className="signal">
      <canvas ref={ref} aria-hidden="true" />
    </div>
  );
}
