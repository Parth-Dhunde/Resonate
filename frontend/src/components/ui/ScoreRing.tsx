"use client";

import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Circular progress ring that fills and counts up from 0 when it enters view or its value changes. */
export function ScoreRing({
  value,
  size = 64,
  stroke = 5,
  label = "Hybrid similarity",
  color = "#7C5CFF",
  className,
}: {
  value: number; // 0..1
  size?: number;
  stroke?: number;
  label?: string;
  color?: string;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = useTransform(mv, (v) => c * (1 - v));
  const [display, setDisplay] = useState(0);
  const v = Math.max(0, Math.min(1, value));

  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      mv.set(v);
      setDisplay(Math.round(v * 100));
      return;
    }
    const ctl = animate(mv, v, { duration: 1.2, ease: [0.22, 1, 0.36, 1], onUpdate: (x) => setDisplay(Math.round(x * 100)) });
    return () => ctl.stop();
  }, [inView, v, mv, reduce]);

  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }} role="img" aria-label={`${label}: ${Math.round(v * 100)}%`}>
      <svg ref={ref} width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(245,247,250,0.08)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          style={{ strokeDashoffset: dash, filter: `drop-shadow(0 0 6px ${color}88)` }}
        />
      </svg>
      <span aria-hidden className="absolute inset-0 grid place-items-center font-mono text-sm font-medium tabular-nums">
        {display}
      </span>
    </div>
  );
}

/** Thin horizontal bar used for lyric/audio sub-scores. */
export function MiniBar({ label, value, color = "#9B83FF" }: { label: string; value: number; color?: string }) {
  const reduce = useReducedMotion();
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="flex items-center gap-3">
      <span className="w-12 font-mono text-[10px] uppercase tracking-widest text-fg-2">{label}</span>
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-fg/[0.07]"
        role="meter"
        aria-label={`${label} score`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
      >
        <motion.div
          className="h-full origin-left rounded-full"
          style={{ backgroundColor: color, width: "100%" }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: v }}
          transition={{ duration: reduce ? 0 : 1, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <span className="w-8 text-right font-mono text-xs tabular-nums text-fg-2">{Math.round(v * 100)}</span>
    </div>
  );
}
