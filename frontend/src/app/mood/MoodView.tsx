"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SplitWords } from "@/components/motion/Reveal";
import { TiltCard } from "@/components/motion/TiltCard";
import { PlayButton } from "@/components/player/PlayButton";
import { SongArt } from "@/components/song/CoverArt";
import { CardSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { ScoreRing } from "@/components/ui/ScoreRing";
import { api, type MoodResponse } from "@/lib/api";
import { cn, hasGenre } from "@/lib/utils";

const PROMPTS = [
  "sad rainy night songs",
  "confident gym energy",
  "neon city drive at midnight",
  "calm ocean, slow breathing",
  "summer love on the beach",
  "angry rebel anthem",
  "cozy folk morning at home",
];

export function MoodView() {
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const [pi, setPi] = useState(0);
  const [data, setData] = useState<MoodResponse | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState("");
  const [ripple, setRipple] = useState(0);

  // Cycle the animated placeholder while the field is empty.
  useEffect(() => {
    if (q || reduce) return;
    const t = setInterval(() => setPi((i) => (i + 1) % PROMPTS.length), 2800);
    return () => clearInterval(t);
  }, [q, reduce]);

  const run = async (query: string) => {
    const text = query.trim();
    if (text.length < 2) return;
    setRipple((r) => r + 1);
    setStatus("loading");
    try {
      setData(await api.mood(text, 12));
      setStatus("ready");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  };

  const queryTerms = new Set(data?.query_terms ?? []);

  return (
    <div className="container-x pb-32 pt-28 md:pt-36">
      <div aria-hidden className="pointer-events-none absolute right-0 top-20 h-[50vh] w-[50vw] rounded-full bg-data-pink/10 blur-[140px]" />
      <header className="relative max-w-5xl">
        <p className="eyebrow mb-4">Mood search</p>
        <SplitWords text="Describe a feeling. We'll find the songs." accent={["feeling."]} className="font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]" />
      </header>

      <form
        className="relative mt-12 max-w-4xl"
        onSubmit={(e) => {
          e.preventDefault();
          run(q || PROMPTS[pi]);
          if (!q) setQ(PROMPTS[pi]);
        }}
      >
        <AnimatePresence>
          {ripple > 0 && !reduce && (
            <motion.span
              key={ripple}
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-2xl border border-violet"
              initial={{ scale: 1, opacity: 0.8 }}
              animate={{ scale: 1.25, opacity: 0 }}
              transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            />
          )}
        </AnimatePresence>
        <div className={cn("glass relative flex items-center gap-4 rounded-2xl p-3 pl-6 transition-shadow", focused && "border-violet/60 shadow-glow")}>
          <label htmlFor="mood-input" className="sr-only">
            Describe a mood
          </label>
          <div className="relative flex-1">
            <input
              id="mood-input"
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoComplete="off"
              maxLength={200}
              className="h-14 w-full bg-transparent font-display text-xl font-semibold tracking-tight focus:outline-none focus-visible:outline-none md:h-16 md:text-3xl"
            />
            {!q && (
              <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={pi}
                    className="truncate font-display text-xl font-semibold tracking-tight text-fg-3 md:text-3xl"
                    initial={{ y: reduce ? 0 : "100%", opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: reduce ? 0 : "-100%", opacity: 0 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {PROMPTS[pi]}…
                  </motion.span>
                </AnimatePresence>
              </div>
            )}
          </div>
          <button
            type="submit"
            aria-label="Search by mood"
            className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-violet text-white transition-colors hover:bg-violet-hover md:h-16 md:w-16"
          >
            <ArrowRight />
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {PROMPTS.slice(0, 5).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setQ(p);
                run(p);
              }}
              className="chip transition-colors hover:border-violet/50 hover:text-fg"
            >
              {p}
            </button>
          ))}
        </div>
      </form>

      <section aria-live="polite" aria-busy={status === "loading"} className="relative mt-16">
        {status === "idle" && (
          <p className="max-w-md text-fg-2">
            Your words are cleaned, expanded with a small mood lexicon, vectorised with TF-IDF and blended with sentence embeddings, then matched against every song&apos;s lyrics. Only keywords are shown, never lyrics.
          </p>
        )}
        {status === "loading" && (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <CardSkeleton key={i} i={i} />
            ))}
          </div>
        )}
        {status === "error" && <ErrorState message={error} onRetry={() => run(q)} />}
        {status === "ready" && data && (
          <>
            {data.query_terms.length > 0 && (
              <div className="mb-8 flex flex-wrap items-center gap-2">
                <span className="eyebrow mr-2">Query vector</span>
                {data.query_terms.slice(0, 14).map((t) => (
                  <span key={t} className="chip">
                    {t}
                  </span>
                ))}
              </div>
            )}
            {data.results.length === 0 ? (
              <EmptyState hint="Try different words, like “lonely”, “summer” or “confident”." />
            ) : (
              <motion.ol key={data.query} className="grid gap-4 md:grid-cols-2" initial="hidden" animate="show" transition={{ staggerChildren: 0.06 }}>
                {data.results.map((s, i) => (
                  <motion.li key={s.id} variants={{ hidden: { opacity: 0, y: reduce ? 0 : 24 }, show: { opacity: 1, y: 0 } }}>
                    <TiltCard max={4} className="surface h-full rounded-2xl p-5">
                      <div className="flex gap-4">
                        <div className="relative h-20 w-20 shrink-0">
                          <SongArt song={s} className="h-full w-full" />
                          <PlayButton song={s} size={32} className="absolute -bottom-2 -right-2" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <span className="font-mono text-[10px] text-fg-3">{String(i + 1).padStart(2, "0")}</span>
                              <h3 className="truncate font-display text-lg font-bold tracking-tight">{s.title}</h3>
                              <p className="truncate text-sm text-fg-2">
                                {s.artist}
                                {hasGenre(s.genre) && (
                                  <>
                                    {" · "}
                                    <span className="font-mono text-xs">{s.genre}</span>
                                  </>
                                )}
                              </p>
                            </div>
                            <ScoreRing value={Math.min(1, s.score * 1.6)} size={52} label="Mood match" color="#F472B6" />
                          </div>
                        </div>
                      </div>
                      <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Keywords (matching ones highlighted)">
                        {Array.from(new Set([...s.matched_keywords, ...s.keywords])).slice(0, 9).map((k) => {
                          const hit = s.matched_keywords.includes(k) || queryTerms.has(k);
                          return (
                            <li key={k} className={cn("chip !py-0.5 text-[11px]", hit && "chip-glow")}>
                              {hit && <span className="sr-only">matched: </span>}
                              {k}
                            </li>
                          );
                        })}
                      </ul>
                      <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                        <span className="font-mono text-[10px] text-fg-3">
                          tfidf {s.tfidf_score.toFixed(2)} · embed {s.embedding_score.toFixed(2)}
                        </span>
                        <Link href={`/discover?song=${s.id}`} className="font-mono text-xs text-violet-hover hover:text-fg">
                          find similar →
                        </Link>
                      </div>
                    </TiltCard>
                  </motion.li>
                ))}
              </motion.ol>
            )}
          </>
        )}
      </section>
    </div>
  );
}
