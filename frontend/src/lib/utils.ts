import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Cluster palette: brand accent + the four data colours, extended with three harmonious tints. */
export const CLUSTER_COLORS = ["#7C5CFF", "#22D3EE", "#F472B6", "#FACC15", "#34D399", "#FB923C", "#60A5FA", "#C084FC"];
export const clusterColor = (c: number) => CLUSTER_COLORS[c % CLUSTER_COLORS.length];

/** Songs without a Spotify audio match have no genre; the API reports it as "unknown". */
export const hasGenre = (genre: string) => !!genre && genre !== "unknown";

export const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);

/**
 * Props for an SVG stroke "draw-in". Framer's SVG typings reject numeric `pathLength`
 * targets in this version, so these are passed as a spread.
 */
export const drawProps = (
  opts: { delay?: number; duration?: number; inView?: boolean; from?: number } = {},
): Record<string, unknown> => ({
  initial: { pathLength: opts.from ?? 0 },
  [opts.inView === false ? "animate" : "whileInView"]: { pathLength: 1 },
  ...(opts.inView === false ? {} : { viewport: { amount: 0.6 } }),
  transition: { duration: opts.duration ?? 0.8, delay: opts.delay ?? 0 },
});

export const RADAR_KEYS = ["danceability", "energy", "valence", "acousticness", "tempo"] as const;
