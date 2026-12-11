"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { AudioFeatures } from "@/lib/api";
import { RADAR_KEYS } from "@/lib/utils";

const SHORT: Record<string, string> = { danceability: "dance", energy: "energy", valence: "valence", acousticness: "acoustic", tempo: "tempo" };

function points(f: AudioFeatures, r: number, c: number) {
  return RADAR_KEYS.map((k, i) => {
    const a = (Math.PI * 2 * i) / RADAR_KEYS.length - Math.PI / 2;
    const v = Math.max(0.04, f[k]);
    return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v] as const;
  });
}

/** Small radar comparing two songs' normalised audio features. */
export function RadarChart({ seed, match, size = 200 }: { seed: AudioFeatures; match: AudioFeatures; size?: number }) {
  const reduce = useReducedMotion();
  const c = size / 2;
  const r = size / 2 - 28;
  const toPath = (f: AudioFeatures) => points(f, r, c).map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("") + "Z";
  const desc = RADAR_KEYS.map((k) => `${k}: seed ${Math.round(seed[k] * 100)}, match ${Math.round(match[k] * 100)}`).join("; ");

  return (
    <figure className="flex flex-col items-center gap-2">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Audio feature radar. ${desc}`}>
        {[0.25, 0.5, 0.75, 1].map((s) => (
          <polygon
            key={s}
            points={RADAR_KEYS.map((_, i) => {
              const a = (Math.PI * 2 * i) / RADAR_KEYS.length - Math.PI / 2;
              return `${c + Math.cos(a) * r * s},${c + Math.sin(a) * r * s}`;
            }).join(" ")}
            fill="none"
            stroke="rgba(245,247,250,0.08)"
          />
        ))}
        {RADAR_KEYS.map((k, i) => {
          const a = (Math.PI * 2 * i) / RADAR_KEYS.length - Math.PI / 2;
          return (
            <g key={k}>
              <line x1={c} y1={c} x2={c + Math.cos(a) * r} y2={c + Math.sin(a) * r} stroke="rgba(245,247,250,0.06)" />
              <text
                x={c + Math.cos(a) * (r + 15)}
                y={c + Math.sin(a) * (r + 15)}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-fg-2 font-mono text-[9px] uppercase"
              >
                {SHORT[k]}
              </text>
            </g>
          );
        })}
        <motion.path
          d={toPath(seed)}
          fill="rgba(245,247,250,0.06)"
          stroke="#9AA3AF"
          strokeWidth={1.25}
          strokeDasharray="3 3"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
        />
        <motion.path
          d={toPath(match)}
          fill="rgba(124,92,255,0.22)"
          stroke="#7C5CFF"
          strokeWidth={1.5}
          style={{ transformOrigin: "center", transformBox: "view-box" }}
          initial={reduce ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <figcaption className="flex gap-4 font-mono text-[10px] uppercase tracking-widest text-fg-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3 border-t border-dashed border-fg-2" /> seed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3 bg-violet" /> match
        </span>
      </figcaption>
    </figure>
  );
}
