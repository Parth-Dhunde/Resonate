"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Maximize2 } from "lucide-react";
import { useId, useState } from "react";
import { TiltCard } from "@/components/motion/TiltCard";
import { MiniBar, ScoreRing } from "@/components/ui/ScoreRing";
import type { AudioFeatures, Recommendation } from "@/lib/api";
import { cn, hasGenre } from "@/lib/utils";
import { PlayButton } from "@/components/player/PlayButton";
import { SongArt } from "./CoverArt";
import { RadarChart } from "./RadarChart";

export function KeywordChips({ terms, glow = true, className }: { terms: { term: string; weight?: number }[]; glow?: boolean; className?: string }) {
  if (!terms.length) return <p className="font-mono text-xs text-fg-3">No shared keywords: this one matched on sound.</p>;
  return (
    <ul className={cn("flex flex-wrap gap-2", className)} aria-label="Shared keywords">
      {terms.map((k, i) => (
        <motion.li
          key={k.term}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: i * 0.05 }}
          className={cn("chip", glow && "chip-glow")}
          style={glow && k.weight != null ? { opacity: 0.55 + k.weight * 0.45 } : undefined}
        >
          {k.term}
          {k.weight != null && <span className="text-[10px] text-fg-3">{k.weight.toFixed(2)}</span>}
        </motion.li>
      ))}
    </ul>
  );
}

export function SongCard({
  song,
  rank,
  seedFeatures,
  score,
  onOpen,
  active = false,
}: {
  song: Recommendation;
  rank: number;
  seedFeatures?: AudioFeatures;
  score: number;
  onOpen: () => void;
  /** True while this song is shown in the detail view (its shared elements live there). */
  active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const panelId = useId();

  return (
    <TiltCard max={4} className="surface group rounded-2xl">
      <div className="flex gap-4 p-4 md:gap-5 md:p-5">
        <div className="relative shrink-0">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open details for ${song.title} by ${song.artist}`}
          className="relative block rounded-xl"
        >
          {active ? (
            <div className="h-20 w-20 rounded-xl bg-ink-2 md:h-24 md:w-24" />
          ) : (
            <motion.div layoutId={reduce ? undefined : `cover-${song.id}`} className="h-20 w-20 md:h-24 md:w-24">
              <SongArt song={song} className="h-full w-full" />
            </motion.div>
          )}
          <span className="absolute left-1.5 top-1.5 rounded-md bg-ink/70 px-1.5 font-mono text-[10px] backdrop-blur">
            {String(rank).padStart(2, "0")}
          </span>
        </button>
        <PlayButton song={song} size={34} className="absolute -bottom-2 -right-2" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <motion.h3 layoutId={reduce || active ? undefined : `title-${song.id}`} className="truncate font-display text-lg font-bold tracking-tight md:text-xl">
                {song.title}
              </motion.h3>
              <p className="truncate text-sm text-fg-2">{song.artist}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hasGenre(song.genre) && <span className="chip !py-0.5 text-[10px]">{song.genre}</span>}
                {!song.has_audio && <span className="chip !py-0.5 text-[10px]" title="No audio features for this pair: scored on lyrics alone">Lyrics only</span>}
              </div>
            </div>
            <ScoreRing value={score} size={56} />
          </div>
          <div className="mt-4 space-y-2">
            <MiniBar label="lyric" value={song.lyric_score} color="#9B83FF" />
            {song.has_audio && <MiniBar label="audio" value={song.audio_score} color="#22D3EE" />}
          </div>
        </div>
      </div>

      <div className="flex items-center border-t border-line">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-2 rounded-bl-2xl px-5 py-3 text-left font-mono text-xs uppercase tracking-widest text-fg-2 transition-colors hover:text-fg"
        >
          Why it matched
          <ChevronDown size={14} className={cn("transition-transform duration-300", open && "rotate-180")} />
        </button>
        <button
          type="button"
          onClick={onOpen}
          className="flex items-center gap-2 rounded-br-2xl border-l border-line px-5 py-3 font-mono text-xs uppercase tracking-widest text-fg-2 transition-colors hover:text-fg"
        >
          <Maximize2 size={12} /> Detail
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="why-panel"
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className={cn("grid gap-6 border-t border-line p-5", song.has_audio && "sm:grid-cols-[1fr_auto] sm:items-center")}>
              <div>
                <p className="eyebrow mb-3">Top shared TF-IDF terms</p>
                <KeywordChips terms={song.shared_keywords} />
              </div>
              {seedFeatures && song.has_audio && <RadarChart seed={seedFeatures} match={song.audio_norm} size={180} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </TiltCard>
  );
}
