"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * The "resonance ripple" mark: five EQ bars (middle tallest, in accent) flanked by two arcs.
 * Bars breathe on a ~2s idle loop and pulse quickly while `busy` (a request in flight or audio playing).
 * The bars use CSS keyframes (globals.css, .logo-bar): Framer Motion didn't apply scale transforms to these
 * <rect>s. Reduced motion is handled in that CSS.
 */
const BARS = [
  { x: 18, y: 27, h: 10, fill: "#F5F7FA", d: 0.3 },
  { x: 24, y: 22, h: 20, fill: "#F5F7FA", d: 0.15 },
  { x: 30, y: 16, h: 32, fill: "#7C5CFF", d: 0 },
  { x: 36, y: 22, h: 20, fill: "#F5F7FA", d: 0.15 },
  { x: 42, y: 27, h: 10, fill: "#F5F7FA", d: 0.3 },
];

export function LogoMark({ busy = false, className, animate = true }: { busy?: boolean; className?: string; animate?: boolean }) {
  const reduce = useReducedMotion();
  const live = animate && !reduce;
  const dur = busy ? 0.55 : 2;
  return (
    <svg viewBox="0 0 64 64" className={cn("h-8 w-8", className)} aria-hidden="true" data-eq={animate ? (busy ? "busy" : "idle") : "off"}>
      <motion.path
        d="M14 18 A20 20 0 0 0 14 46"
        fill="none"
        stroke="#7C5CFF"
        strokeWidth="3"
        strokeLinecap="round"
        initial={{ opacity: 0.5 }}
        animate={live ? { opacity: busy ? [0.3, 0.9, 0.3] : [0.35, 0.6, 0.35], x: busy ? [0, -1.5, 0] : 0 } : undefined}
        transition={{ duration: dur, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.path
        d="M50 18 A20 20 0 0 1 50 46"
        fill="none"
        stroke="#7C5CFF"
        strokeWidth="3"
        strokeLinecap="round"
        initial={{ opacity: 0.5 }}
        animate={live ? { opacity: busy ? [0.3, 0.9, 0.3] : [0.35, 0.6, 0.35], x: busy ? [0, 1.5, 0] : 0 } : undefined}
        transition={{ duration: dur, repeat: Infinity, ease: "easeInOut" }}
      />
      {BARS.map((b, i) => (
        <rect
          key={i}
          className="logo-bar"
          x={b.x}
          y={b.y}
          width={4}
          height={b.h}
          rx={2}
          fill={b.fill}
          style={{ animationDelay: `${busy ? b.d * 0.6 : b.d}s` }}
        />
      ))}
    </svg>
  );
}

export function Logo({ busy, className }: { busy?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark busy={busy} />
      <span className="font-display text-xl font-bold lowercase tracking-[-0.04em]">resonate</span>
    </span>
  );
}
