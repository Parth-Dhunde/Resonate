"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Loader2, Pause, Play, VolumeX, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef } from "react";
import { player, UNAVAILABLE_TEXT, usePlayer, usePlayerProgress } from "@/lib/player";
import { cn } from "@/lib/utils";
import { ListenLinks } from "./ListenLinks";

const PREVIEW_SECONDS = 30;
const fmt = (s: number) => `0:${String(Math.floor(s)).padStart(2, "0")}`;

/** The single global player bar. Appears once something is played; reserves its height via --player-h. */
export function MiniPlayer() {
  const { track, status, reason } = usePlayer();
  const progress = usePlayerProgress(track?.id);
  const reduce = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);

  // Let fixed-bottom UI (and the page end) make room for the bar.
  useEffect(() => {
    const root = document.documentElement;
    const el = bar.current;
    if (!track || !el) {
      root.style.setProperty("--player-h", "0px");
      return;
    }
    const ro = new ResizeObserver(() => root.style.setProperty("--player-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.setProperty("--player-h", "0px");
    };
  }, [track]);

  const playing = status === "playing";
  const unavailable = status === "unavailable";
  return (
    <AnimatePresence>
      {track && (
        <motion.div
          key="mini-player"
          ref={bar}
          role="region"
          aria-label="Now playing"
          initial={{ y: reduce ? 0 : "100%", opacity: reduce ? 0 : 1 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: reduce ? 0 : "100%", opacity: reduce ? 0 : 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="glass fixed inset-x-0 bottom-0 z-[55] border-t border-line"
        >
          {/* progress / seek */}
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => player.seek(Number(e.target.value) / 1000)}
            aria-label="Seek within the preview"
            aria-valuetext={`${fmt(progress * PREVIEW_SECONDS)} of ${fmt(PREVIEW_SECONDS)}`}
            disabled={status === "unavailable" || status === "loading"}
            className="player-seek absolute inset-x-0 -top-[3px] h-[6px] w-full cursor-pointer appearance-none bg-transparent"
            style={{ ["--p" as string]: `${progress * 100}%` }}
          />
          <div className="container-x flex items-center gap-3 py-3 md:gap-5">
            <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-violet to-data-cyan">
              {track.cover && <Image src={track.cover} alt="" fill unoptimized sizes="44px" className="object-cover" />}
            </div>
            <button
              type="button"
              onClick={() => (playing || status === "loading" ? player.pause() : player.resume())}
              disabled={unavailable}
              aria-label={unavailable ? "Preview unavailable" : playing ? "Pause" : "Play"}
              className={cn(
                "grid h-10 w-10 shrink-0 place-items-center rounded-full transition-transform",
                unavailable ? "border border-dashed border-line text-fg-3" : "bg-fg text-ink hover:scale-105",
              )}
            >
              {unavailable ? (
                <VolumeX size={16} aria-hidden />
              ) : status === "loading" ? (
                <Loader2 size={16} className="animate-spin" aria-hidden />
              ) : playing ? (
                <Pause size={16} fill="currentColor" aria-hidden />
              ) : (
                <Play size={16} fill="currentColor" className="translate-x-[1px]" aria-hidden />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{track.title}</p>
              {unavailable ? (
                <p className="line-clamp-2 text-xs text-fg-2" role="status">
                  <span className="font-semibold text-data-yellow/90">Preview unavailable.</span> {UNAVAILABLE_TEXT[reason ?? "none"]}
                  {reason === "busy" ? "." : ". Try one of these instead."}
                </p>
              ) : (
                <p className="truncate text-xs text-fg-2">{track.artist}</p>
              )}
            </div>
            {unavailable && reason === "busy" && (
              <button type="button" onClick={() => player.toggle(track)} className="chip shrink-0 transition-colors hover:border-violet/60 hover:text-fg">
                Try again
              </button>
            )}
            {!unavailable && (
              <span className="hidden font-mono text-xs tabular-nums text-fg-3 sm:block" aria-hidden>
                {fmt(progress * PREVIEW_SECONDS)} / {fmt(PREVIEW_SECONDS)}
              </span>
            )}
            <ListenLinks
              title={track.title}
              artist={track.artist}
              appleMusicUrl={track.source === "itunes" ? track.sourceUrl : null}
              compact
              className={unavailable ? "hidden sm:flex" : "hidden lg:flex"}
            />
            {track.sourceUrl && !unavailable && (
              <a
                href={track.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden font-mono text-[10px] uppercase tracking-widest text-fg-3 transition-colors hover:text-fg md:block"
              >
                Preview · {track.source === "itunes" ? "Apple Music" : "Deezer"}
              </a>
            )}
            <button
              type="button"
              onClick={() => player.close()}
              aria-label="Close player"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-fg-2 transition-colors hover:text-fg"
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
