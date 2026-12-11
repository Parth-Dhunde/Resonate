"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AudioWaveform, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { MiniBar, ScoreRing } from "@/components/ui/ScoreRing";
import type { AudioFeatures, Recommendation } from "@/lib/api";
import { RADAR_KEYS, hasGenre } from "@/lib/utils";
import { ListenLinks } from "@/components/player/ListenLinks";
import { PlayButton } from "@/components/player/PlayButton";
import { useMedia } from "@/lib/media";
import { SongArt } from "./CoverArt";
import { RadarChart } from "./RadarChart";
import { KeywordChips } from "./SongCard";

/** Expanded song view. Cover + title share layoutIds with the card for a seamless morph. */
export function SongDetail({
  song,
  seedFeatures,
  score,
  onClose,
  onUseAsSeed,
}: {
  song: Recommendation | null;
  seedFeatures?: AudioFeatures;
  score?: number;
  onClose: () => void;
  onUseAsSeed: (id: number) => void;
}) {
  const reduce = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!song) return;
    const prev = document.activeElement as HTMLElement | null;
    const lenis = (window as unknown as { __lenis?: { stop(): void; start(): void } }).__lenis;
    lenis?.stop();
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])");
        const first = f[0],
          last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      lenis?.start();
      prev?.focus?.();
    };
  }, [song, onClose]);

  return (
    <AnimatePresence>
      {song && (
        <div key="song-detail" className="fixed inset-0 z-[60] flex items-end justify-center md:items-center md:p-8">
          <motion.div
            className="absolute inset-0 bg-ink/80 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`detail-title-${song.id}`}
            className="glass relative max-h-[92svh] w-full max-w-4xl overflow-auto rounded-t-2xl md:rounded-2xl"
            initial={{ opacity: 0, y: reduce ? 0 : 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduce ? 0 : 40 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            data-lenis-prevent
          >
            <button
              ref={closeRef}
              onClick={onClose}
              aria-label="Close detail"
              className="absolute right-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full border border-line bg-ink/60 backdrop-blur"
            >
              <X size={16} />
            </button>
            <div className="grid gap-8 p-6 md:grid-cols-[minmax(0,320px)_1fr] md:p-10">
              <div className="flex flex-col gap-4">
                <div className="relative w-full max-w-[320px]">
                  <motion.div layoutId={reduce ? undefined : `cover-${song.id}`} className="aspect-square w-full">
                    <SongArt song={song} size="xl" sizes="320px" className="h-full w-full" rounded="rounded-2xl" />
                  </motion.div>
                  <PlayButton song={song} size={64} className="absolute bottom-4 right-4" />
                </div>
                <MediaCredit id={song.id} />
              </div>
              <div className="flex flex-col gap-6">
                <div>
                  <div className="flex flex-wrap gap-2 pr-12">
                    {hasGenre(song.genre) && <span className="chip">{song.genre}</span>}
                    {!song.has_audio && <span className="chip">Lyrics only</span>}
                  </div>
                  <motion.h2
                    id={`detail-title-${song.id}`}
                    layoutId={reduce ? undefined : `title-${song.id}`}
                    className="mt-4 font-display text-4xl font-bold tracking-[-0.03em] md:text-5xl"
                  >
                    {song.title}
                  </motion.h2>
                  <p className="mt-1 text-lg text-fg-2">{song.artist}</p>
                </div>
                <div className="flex items-center gap-6">
                  <ScoreRing value={score ?? song.hybrid_score} size={88} stroke={6} />
                  <div className="flex-1 space-y-2">
                    <MiniBar label="lyric" value={song.lyric_score} color="#9B83FF" />
                    {song.has_audio && <MiniBar label="audio" value={song.audio_score} color="#22D3EE" />}
                  </div>
                </div>
                <div>
                  <p className="eyebrow mb-3">Shared keywords</p>
                  <KeywordChips terms={song.shared_keywords} />
                </div>
                <div>
                  <p className="eyebrow mb-3">Song signature</p>
                  <KeywordChips terms={song.keywords.map((term) => ({ term }))} glow={false} />
                </div>
                <ListenLinks title={song.title} artist={song.artist} songId={song.id} />
              </div>
            </div>
            {song.has_audio ? (
            <div className="grid gap-8 border-t border-line p-6 md:grid-cols-2 md:p-10">
              {seedFeatures && <RadarChart seed={seedFeatures} match={song.audio_norm} size={240} />}
              <dl className="grid grid-cols-2 content-center gap-x-6 gap-y-4">
                {RADAR_KEYS.map((k) => (
                  <div key={k} className="border-b border-line pb-2">
                    <dt className="eyebrow">{k}</dt>
                    <dd className="font-mono text-xl tabular-nums">
                      {k === "tempo" ? `${Math.round(song.audio_features.tempo)} bpm` : song.audio_features[k].toFixed(2)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            ) : (
              <p className="border-t border-line p-6 font-mono text-xs text-fg-3 md:px-10">
                Lyrics only: Spotify audio features aren&apos;t available for both songs, so this score uses lyric similarity alone.
              </p>
            )}
            <div className="flex justify-end border-t border-line p-6">
              <button
                onClick={() => onUseAsSeed(song.id)}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-violet px-6 text-sm font-semibold text-white transition-colors hover:bg-violet-hover"
              >
                <AudioWaveform size={16} /> Find songs like this
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Attribution for real artwork/previews: the matched track's page on Apple Music or Deezer. */
function MediaCredit({ id }: { id: number }) {
  const media = useMedia(id);
  const href = media?.apple_music_url ?? media?.deezer_url;
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="w-fit font-mono text-[10px] uppercase tracking-widest text-fg-3 transition-colors hover:text-fg"
    >
      Artwork &amp; preview via {media?.source === "itunes" ? "Apple Music" : "Deezer"} ↗
    </a>
  );
}
