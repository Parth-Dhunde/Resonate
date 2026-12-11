"use client";

import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { Shuffle } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SplitWords } from "@/components/motion/Reveal";
import { PlayButton } from "@/components/player/PlayButton";
import { SongArt } from "@/components/song/CoverArt";
import { KeywordChips, SongCard } from "@/components/song/SongCard";
import { SongDetail } from "@/components/song/SongDetail";
import { SongSearch } from "@/components/song/SongSearch";
import { CardSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { WeightSlider } from "@/components/ui/WeightSlider";
import { api, hybridScore, type RecommendResponse, type Recommendation, type Song } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";

export function DiscoverView() {
  const router = useRouter();
  const params = useSearchParams();
  const reduce = useReducedMotion();
  const seedId = params.get("song") != null ? Number(params.get("song")) : null;

  const [w, setW] = useState(0.6);
  const dw = useDebounced(w, 220);
  const [data, setData] = useState<RecommendResponse | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Recommendation | null>(null);
  const [picks, setPicks] = useState<Song[]>([]);
  const [nonce, setNonce] = useState(0);

  const selectSeed = useCallback(
    (id: number) => {
      setDetail(null);
      router.push(`/discover?song=${id}`, { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    if (seedId == null) api.search("").then(setPicks).catch(() => {});
  }, [seedId]);

  // Fetch when the seed or (debounced) weight changes. Old results stay visible while refetching.
  useEffect(() => {
    if (seedId == null || Number.isNaN(seedId)) return;
    const ctl = new AbortController();
    setStatus((s) => (data?.seed.id === seedId ? s : "loading"));
    api
      .recommend(seedId, dw, 10, ctl.signal)
      .then((r) => {
        setData(r);
        setStatus("ready");
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setError(e.message);
        setStatus("error");
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedId, dw, nonce]);

  // Instant local re-rank while the slider moves (same formula the API uses).
  const ranked = useMemo(() => {
    if (!data) return [];
    return data.results
      .map((r) => ({ r, score: hybridScore(r, w) }))
      .sort((a, b) => b.score - a.score);
  }, [data, w]);

  const seed = data?.seed.id === seedId ? data.seed : null;
  const detailScore = detail ? hybridScore(detail, w) : undefined;

  return (
    <div className="container-x pb-32 pt-28 md:pt-36">
      <header className="mb-12 grid gap-8 md:mb-16 md:grid-cols-12 md:items-end">
        <div className="md:col-span-7">
          <p className="eyebrow mb-4">Song recommender</p>
          <SplitWords text="What does your song resonate with?" accent={["resonate"]} className="font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]" />
        </div>
        <div className="md:col-span-5">
          <SongSearch size="md" onSelect={(s) => selectSeed(s.id)} autoFocus={seedId == null} />
        </div>
      </header>

      {seedId == null ? (
        <section aria-labelledby="picks-title">
          <h2 id="picks-title" className="eyebrow mb-6">
            Or start from one of these
          </h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {picks.map((s, i) => (
              <motion.li key={s.id} className="relative" initial={{ opacity: 0, y: reduce ? 0 : 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                <PlayButton song={s} size={44} className="absolute right-3 top-3 z-10" />
                <button onClick={() => selectSeed(s.id)} className="group w-full rounded-2xl text-left">
                  <SongArt song={s} sizes="(min-width: 640px) 25vw, 50vw" className="aspect-square w-full transition-transform duration-500 group-hover:scale-[1.02]" rounded="rounded-2xl" />
                  <span className="mt-3 block truncate font-display font-bold">{s.title}</span>
                  <span className="block truncate text-sm text-fg-2">{s.artist}</span>
                </button>
              </motion.li>
            ))}
          </ul>
          {!picks.length && <EmptyState title="Pick a song to begin." hint="Search above to find something you love." />}
        </section>
      ) : (
        <div className="grid gap-10 lg:grid-cols-12">
          {/* seed + controls */}
          <aside className="lg:col-span-4">
            <div className="lg:sticky lg:top-28">
              {seed ? (
                <motion.div key={seed.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="surface relative overflow-hidden rounded-2xl">
                  <div aria-hidden className="pointer-events-none absolute -inset-10 opacity-40 blur-[60px]">
                    <SongArt song={seed} className="h-full w-full" />
                  </div>
                  <div className="relative flex gap-4 p-5 lg:flex-col">
                    <div className="relative w-24 shrink-0 lg:w-full">
                      <SongArt song={seed} size="xl" sizes="(min-width: 1024px) 400px, 96px" className="aspect-square w-full" rounded="rounded-xl" />
                      <PlayButton song={seed} size={52} className="absolute -bottom-2 -right-2 lg:bottom-3 lg:right-3" />
                    </div>
                    <div className="min-w-0">
                      <p className="eyebrow">Seed</p>
                      <h2 className="mt-1 truncate font-display text-2xl font-bold tracking-tight lg:text-3xl">{seed.title}</h2>
                      <p className="truncate text-fg-2">{seed.artist}</p>
                      {!seed.has_audio && (
                        <p className="mt-2 font-mono text-[10px] uppercase tracking-widest text-fg-3">
                          No audio features · matched on lyrics only
                        </p>
                      )}
                      <KeywordChips terms={seed.keywords.slice(0, 6).map((term) => ({ term }))} glow={false} className="mt-4 hidden sm:flex" />
                    </div>
                  </div>
                </motion.div>
              ) : (
                <div className="shimmer surface aspect-[4/5] rounded-2xl" aria-hidden />
              )}
              {/* desktop slider */}
              <div className="surface mt-4 hidden rounded-2xl p-5 lg:block">
                <p className="eyebrow mb-4">Weight</p>
                <WeightSlider value={w} onChange={setW} />
                <p className="mt-4 text-xs text-fg-3">Results re-rank live as you drag.</p>
              </div>
            </div>
          </aside>

          {/* results */}
          <section aria-labelledby="results-title" aria-busy={status === "loading"} className="lg:col-span-8">
            <div className="mb-6 flex items-baseline justify-between">
              <h2 id="results-title" className="font-display text-2xl font-bold tracking-tight">
                Top 10 resonances
              </h2>
              <span className="font-mono text-xs text-fg-3">hybrid = w·lyric + (1−w)·audio</span>
            </div>

            {status === "error" ? (
              <ErrorState message={error} onRetry={() => setNonce((n) => n + 1)} />
            ) : status === "loading" || !data ? (
              <div className="grid gap-4">
                {Array.from({ length: 5 }, (_, i) => (
                  <CardSkeleton key={i} i={i} />
                ))}
              </div>
            ) : ranked.length === 0 ? (
              <EmptyState>
                <button onClick={() => picks[0] && selectSeed(picks[0].id)} className="chip mt-2">
                  <Shuffle size={12} /> Try another song
                </button>
              </EmptyState>
            ) : (
              <LayoutGroup>
                <motion.ol key={data.seed.id} className="grid gap-4" initial="hidden" animate="show" transition={{ staggerChildren: 0.06 }}>
                  <AnimatePresence mode="popLayout">
                    {ranked.map(({ r, score }, i) => (
                      <motion.li
                        key={r.id}
                        layout={reduce ? false : "position"}
                        variants={{ hidden: { opacity: 0, y: reduce ? 0 : 24 }, show: { opacity: 1, y: 0 } }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ type: "spring", stiffness: 260, damping: 30 }}
                      >
                        <SongCard song={r} rank={i + 1} score={score} seedFeatures={data.seed.audio_norm} onOpen={() => setDetail(r)} active={detail?.id === r.id} />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </motion.ol>
              </LayoutGroup>
            )}
          </section>
        </div>
      )}

      {/* mobile: slider docked to the bottom of the viewport */}
      {seedId != null && (
        <div className="glass fixed inset-x-3 z-30 rounded-2xl p-4 lg:hidden" style={{ bottom: "calc(var(--player-h) + 0.75rem)" }}>
          <WeightSlider value={w} onChange={setW} />
        </div>
      )}

      <SongDetail song={detail} seedFeatures={data?.seed.audio_norm} score={detailScore} onClose={() => setDetail(null)} onUseAsSeed={selectSeed} />
    </div>
  );
}
