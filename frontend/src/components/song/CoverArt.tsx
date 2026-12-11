"use client";

import { useId, useMemo } from "react";
import type { Song } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Deterministic PRNG so each song always gets the same cover. */
function rng(seed: number) {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/**
 * Generative "album art" derived from audio features:
 *  valence → hue (sad = deep blue/violet, happy = warm amber/pink)
 *  energy → saturation + contrast
 *  danceability → hue spread of the secondary blob
 *  tempo → grain frequency of the noise texture
 *  acousticness → softness (blur) of shapes
 */
export function CoverArt({ song, className, rounded = "rounded-xl" }: { song: Pick<Song, "id" | "audio_norm">; className?: string; rounded?: string }) {
  const uid = useId().replace(/:/g, "");
  const f = song.audio_norm;
  const art = useMemo(() => {
    const r = rng(song.id + 1);
    const hue = 250 + f.valence * 150; // 250 (indigo) → 400 ≡ 40 (amber)
    const sat = 35 + f.energy * 60;
    const light = 42 + f.energy * 14;
    const hue2 = hue + 40 + f.danceability * 120;
    const freq = 0.35 + f.tempo * 1.2;
    const blur = 6 + f.acousticness * 18;
    const blobs = Array.from({ length: 3 }, (_, i) => ({
      cx: 15 + r() * 70,
      cy: 15 + r() * 70,
      rad: 22 + r() * 28,
      h: i === 1 ? hue2 : hue + r() * 30,
    }));
    const rings = Math.round(2 + f.energy * 4);
    return { hue, sat, light, hue2, freq, blur, blobs, rings, rot: r() * 360 };
  }, [song.id, f]);

  return (
    <div className={cn("relative overflow-hidden", rounded, className)} aria-hidden>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
        <defs>
          <linearGradient id={`bg${uid}`} gradientTransform={`rotate(${art.rot} .5 .5)`}>
            <stop offset="0" stopColor={`hsl(${art.hue % 360} ${art.sat}% ${art.light - 28}%)`} />
            <stop offset="1" stopColor={`hsl(${art.hue2 % 360} ${art.sat}% ${art.light - 18}%)`} />
          </linearGradient>
          <filter id={`blur${uid}`}>
            <feGaussianBlur stdDeviation={art.blur} />
          </filter>
          <filter id={`n${uid}`}>
            <feTurbulence type="fractalNoise" baseFrequency={art.freq} numOctaves="2" seed={song.id} />
            <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0" />
          </filter>
        </defs>
        <rect width="100" height="100" fill={`url(#bg${uid})`} />
        <g filter={`url(#blur${uid})`}>
          {art.blobs.map((b, i) => (
            <circle key={i} cx={b.cx} cy={b.cy} r={b.rad} fill={`hsl(${b.h % 360} ${art.sat}% ${art.light}%)`} opacity={0.85} />
          ))}
        </g>
        <g fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.6">
          {Array.from({ length: art.rings }, (_, i) => (
            <circle key={i} cx="50" cy="50" r={10 + i * 9} />
          ))}
        </g>
        <rect width="100" height="100" filter={`url(#n${uid})`} opacity={0.22} style={{ mixBlendMode: "overlay" }} />
      </svg>
    </div>
  );
}
