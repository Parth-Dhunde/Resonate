"use client";

import { useInView } from "framer-motion";
import { Loader2, Pause, Play, VolumeX } from "lucide-react";
import { useRef } from "react";
import type { Song } from "@/lib/api";
import { canPlayPreview, useMedia } from "@/lib/media";
import { player, UNAVAILABLE_TEXT, usePlayer, usePlayerProgress, type UnavailableReason } from "@/lib/player";
import { cn } from "@/lib/utils";

/**
 * Play / pause a song's 30-second preview. The ring fills as the preview plays.
 * Without a playable preview it says so (tooltip + label) and, when pressed, opens the player bar
 * with the reason and links to listen elsewhere.
 */
export function PlayButton({
  song,
  size = 40,
  className,
}: {
  song: Pick<Song, "id" | "title" | "artist">;
  size?: number;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const visible = useInView(ref, { once: true, margin: "200px" });
  const media = useMedia(song.id, visible);
  const { track, status, reason } = usePlayer();
  const progress = usePlayerProgress(song.id);
  const current = track?.id === song.id;
  const playing = current && status === "playing";
  const loading = current && status === "loading";

  // Known not to play: from the player (after a try) or from the media lookup (before one).
  let why: UnavailableReason | null = null;
  if (current && status === "unavailable" && reason !== "busy") why = reason ?? "none";
  else if (media && media.retry_after == null) why = !media.preview_url ? "none" : !canPlayPreview(media) ? "unsupported" : null;

  const stroke = Math.max(2, size / 16);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const icon = Math.round(size * 0.38);
  const info = {
    id: song.id,
    title: song.title,
    artist: song.artist,
    cover: media?.cover_medium ?? null,
    source: media?.source ?? null,
    sourceUrl: media?.apple_music_url ?? media?.deezer_url ?? null,
  };

  const label = why
    ? `Preview unavailable for ${song.title}: ${UNAVAILABLE_TEXT[why]}. Show other ways to listen`
    : playing
      ? `Pause ${song.title}`
      : `Play a 30-second preview of ${song.title} by ${song.artist}`;

  return (
    <button
      ref={ref}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (why) player.showUnavailable(info, why);
        else player.toggle(info);
      }}
      aria-label={label}
      aria-pressed={why ? undefined : playing}
      data-unavailable={why ?? undefined}
      className={cn(
        "group/play relative grid shrink-0 place-items-center rounded-full text-fg shadow-lg backdrop-blur transition-[transform,background-color,opacity] duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-hover",
        why ? "bg-ink/70 text-fg-3 hover:text-fg-2" : "bg-ink/80 hover:scale-105 hover:bg-violet",
        playing && "bg-violet",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="pointer-events-none absolute inset-0 -rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(245,247,250,0.15)"
          strokeWidth={stroke}
          strokeDasharray={why ? `${stroke * 1.5} ${stroke * 1.5}` : undefined}
        />
        {current && !why && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#F5F7FA"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - progress)}
          />
        )}
      </svg>
      {why ? (
        <VolumeX size={icon} aria-hidden />
      ) : loading ? (
        <Loader2 size={icon} className="animate-spin" aria-hidden />
      ) : playing ? (
        <Pause size={icon} fill="currentColor" aria-hidden />
      ) : (
        <Play size={icon} fill="currentColor" className="translate-x-[1px]" aria-hidden />
      )}
      {why && (
        <span
          role="tooltip"
          className="pointer-events-none absolute bottom-full right-0 z-20 mb-2 whitespace-nowrap rounded-md border border-line bg-ink-2 px-2 py-1 font-mono text-[10px] uppercase tracking-widest text-fg-2 opacity-0 shadow-lg transition-opacity group-hover/play:opacity-100 group-focus-visible/play:opacity-100"
        >
          Preview unavailable
        </span>
      )}
    </button>
  );
}
