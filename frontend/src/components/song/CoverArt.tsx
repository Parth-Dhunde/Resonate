"use client";

import Image from "next/image";
import { useInView } from "framer-motion";
import { useId, useMemo, useRef, useState, type Ref } from "react";
import type { Song } from "@/lib/api";
import { useMedia } from "@/lib/media";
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
export function CoverArt({
  song,
  className,
  rounded = "rounded-xl",
  src,
  sizes = "96px",
  rootRef,
}: {
  song: Pick<Song, "id" | "audio_norm">;
  className?: string;
  rounded?: string;
  /** Real album cover. Fades in over the generated art once loaded; the generated art stays on failure. */
  src?: string | null;
  sizes?: string;
  rootRef?: Ref<HTMLDivElement>;
}) {
  const uid = useId().replace(/:/g, "");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const norm = song.audio_norm;
  // Songs without audio features report all-zero values (a song's own data, unlike a recommendation's pair-level has_audio).
  const known = Object.values(norm).some((v) => v > 0);
  const art = useMemo(() => {
    const r = rng(song.id + 1);
    // No audio features: derive a stable palette from the id so covers still differ.
    const p = rng(song.id * 7 + 3);
    const f = known ? norm : { danceability: p(), energy: p(), valence: p(), acousticness: p(), tempo: p() };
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
  }, [song.id, norm, known]);

  return (
    <div ref={rootRef} className={cn("relative overflow-hidden", rounded, className)} aria-hidden>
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
      {src && failed !== src && (
        <Image
          key={src}
          src={src}
          alt=""
          fill
          unoptimized
          sizes={sizes}
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
          className={cn("object-cover transition-opacity duration-700 ease-out", loaded === src ? "opacity-100" : "opacity-0")}
        />
      )}
    </div>
  );
}

/**
 * CoverArt plus the song's real album cover (iTunes / Deezer), fetched only once the cover is near
 * the viewport. The generated art shows immediately and the real one crossfades in over it.
 */
export function SongArt({
  song,
  size = "medium",
  ...rest
}: Omit<React.ComponentProps<typeof CoverArt>, "src" | "rootRef"> & { size?: "small" | "medium" | "xl" }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: true, margin: "200px" });
  const media = useMedia(song.id, visible);
  const src = media ? (size === "xl" ? media.cover_xl : size === "small" ? media.cover_small : media.cover_medium) : null;
  return <CoverArt song={song} src={src} rootRef={ref} {...rest} />;
}
