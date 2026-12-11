"use client";

import { useEffect, useRef } from "react";

type Ripple = { x: number; y: number; t: number };

/**
 * Full-bleed particle waveform. Rows of dots ride layered sine waves; the cursor
 * lifts a soft bulge, clicks send ripples outward. Pauses offscreen / hidden tab.
 * Reduced motion: renders a single static frame.
 */
export default function WaveField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { alpha: true })!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    let w = 0,
      h = 0,
      dpr = 1,
      raf = 0,
      running = true,
      visible = true;
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
    const ripples: Ripple[] = [];

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = r.width;
      h = r.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const ROWS = coarse ? 22 : 34;
    const draw = (time: number) => {
      const t = time / 1000;
      ctx.clearRect(0, 0, w, h);
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      const step = coarse ? 16 : 11;
      const cols = Math.ceil(w / step) + 1;
      for (let i = 0; i < ripples.length; i++) if (t - ripples[i].t > 2.4) ripples.splice(i--, 1);

      for (let r = 0; r < ROWS; r++) {
        const p = r / (ROWS - 1);
        const baseY = h * (0.2 + p * 0.75);
        const amp = 18 + Math.sin(p * Math.PI) * 46;
        const depth = 0.35 + p * 0.65; // nearer rows brighter
        for (let c = 0; c < cols; c++) {
          const x = c * step;
          let y =
            baseY +
            Math.sin(x * 0.006 + t * 0.7 + r * 0.32) * amp * 0.6 +
            Math.sin(x * 0.013 - t * 1.1 + r * 0.17) * amp * 0.25;
          const dx = x - mouse.x,
            dy = y - mouse.y;
          const d2 = dx * dx + dy * dy;
          const pull = Math.exp(-d2 / 18000);
          y -= pull * 38;
          let energy = pull;
          for (const rp of ripples) {
            const age = t - rp.t;
            const radius = age * 520;
            const dist = Math.hypot(x - rp.x, y - rp.y);
            const band = Math.exp(-((dist - radius) ** 2) / 900) * (1 - age / 2.4);
            y += Math.sin((dist - radius) * 0.08) * 14 * band;
            energy += band;
          }
          const a = Math.min(1, 0.08 + depth * 0.22 + energy * 0.7);
          const size = 0.7 + depth * 0.9 + energy * 1.4;
          ctx.fillStyle = energy > 0.15 ? `rgba(155,131,255,${a})` : `rgba(245,247,250,${a * 0.75})`;
          ctx.fillRect(x - size / 2, y - size / 2, size, size);
        }
      }
    };

    const loop = (time: number) => {
      if (running && visible) draw(time);
      raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.tx = e.clientX - r.left;
      mouse.ty = e.clientY - r.top;
      if (mouse.x < -1000) {
        mouse.x = mouse.tx;
        mouse.y = mouse.ty;
      }
    };
    const onLeave = () => {
      mouse.tx = -9999;
      mouse.ty = -9999;
    };
    const onDown = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      if (e.clientY > r.bottom || e.clientY < r.top) return;
      ripples.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() / 1000 });
      if (ripples.length > 5) ripples.shift();
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduce) draw(4000);
    });
    ro.observe(canvas);

    if (reduce) {
      draw(4000);
      return () => ro.disconnect();
    }

    const io = new IntersectionObserver(([en]) => (visible = en.isIntersecting));
    io.observe(canvas);
    const onVis = () => (running = document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    const host = canvas.parentElement!;
    host.addEventListener("pointermove", onMove, { passive: true });
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerdown", onDown);
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden />;
}
