"use client";

import { Loader2, Pause, Play } from "lucide-react";
import type { Song } from "@/lib/api";
import { useMedia } from "@/lib/media";
import { player, usePlayer, usePlayerProgress } from "@/lib/player";
import { cn } from "@/lib/utils";

/**
 * Play / pause a song's 30-second Deezer preview. The ring fills as the preview plays.
 * Disabled (with a reason) when Deezer has no confident match for the song.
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
  const media = useMedia(song.id);
  const { track, status } = usePlayer();
  const progress = usePlayerProgress(song.id);
  const current = track?.id === song.id;
  const playing = current && status === "playing";
  const loading = current && status === "loading";
  const unavailable = media === null || (media !== undefined && !media.deezer_url) || (current && status === "unavailable");

  const stroke = Math.max(2, size / 16);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const icon = Math.round(size * 0.38);

  const label = unavailable
    ? `No preview available for ${song.title}`
    : playing
      ? `Pause ${song.title}`
      : `Play a 30-second preview of ${song.title} by ${song.artist}`;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        player.toggle({ id: song.id, title: song.title, artist: song.artist, cover: media?.cover_medium ?? null, deezerUrl: media?.deezer_url ?? null });
      }}
      disabled={unavailable}
      aria-label={label}
      title={unavailable ? "No preview available" : undefined}
      aria-pressed={playing}
      className={cn(
        "group/play relative grid shrink-0 place-items-center rounded-full bg-ink/80 text-fg shadow-lg backdrop-blur transition-[transform,background-color,opacity] duration-200",
        "hover:scale-105 hover:bg-violet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-hover",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 disabled:hover:bg-ink/80",
        playing && "bg-violet",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="pointer-events-none absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(245,247,250,0.15)" strokeWidth={stroke} />
        {current && (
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
      {loading ? (
        <Loader2 size={icon} className="animate-spin" aria-hidden />
      ) : playing ? (
        <Pause size={icon} fill="currentColor" aria-hidden />
      ) : (
        <Play size={icon} fill="currentColor" className="translate-x-[1px]" aria-hidden />
      )}
    </button>
  );
}
