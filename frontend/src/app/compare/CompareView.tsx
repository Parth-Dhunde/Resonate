"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Link2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SplitWords } from "@/components/motion/Reveal";
import { CoverArt } from "@/components/song/CoverArt";
import { SongSearch } from "@/components/song/SongSearch";
import { CardSkeleton, EmptyState, ErrorState } from "@/components/ui/States";
import { api, type CompareResponse, type MethodMetrics, type ScoredSong } from "@/lib/api";
import { cn, drawProps, hasGenre } from "@/lib/utils";

type Line = { id: number; d: string };

function Row({
  s,
  i,
  shared,
  hot,
  side,
  setRef,
  onHover,
}: {
  s: ScoredSong;
  i: number;
  shared: boolean;
  hot: boolean;
  side: "left" | "right";
  setRef: (el: HTMLLIElement | null) => void;
  onHover: (id: number | null) => void;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.li
      ref={setRef}
      initial={{ opacity: 0, x: reduce ? 0 : side === "left" ? -20 : 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: i * 0.06, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      onPointerEnter={() => shared && onHover(s.id)}
      onPointerLeave={() => onHover(null)}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-2.5 transition-[border-color,background-color] duration-300",
        shared ? "border-violet/40 bg-violet/[0.06]" : "border-line bg-ink-1",
        hot && "border-violet bg-violet/15",
        side === "right" && "flex-row-reverse text-right",
      )}
    >
      <CoverArt song={s} className="h-11 w-11 shrink-0" rounded="rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{s.title}</p>
        <p className="truncate text-xs text-fg-2">
          {s.artist}
          {hasGenre(s.genre) && ` · ${s.genre}`}
        </p>
      </div>
      {shared && (
        <span className="hidden font-mono text-[10px] text-violet-hover max-lg:inline">
          <Link2 size={12} className="inline" /> both
        </span>
      )}
      <span className="w-12 font-mono text-sm tabular-nums">{s.score.toFixed(3)}</span>
    </motion.li>
  );
}

function Metrics({ m, color, genreKnown }: { m: MethodMetrics; color: string; genreKnown: boolean }) {
  const items = [
    ["genre match", genreKnown ? `${m.genre_match_pct}%` : "n/a"],
    ["avg score", m.avg_score.toFixed(3)],
    ["response", `${m.response_ms.toFixed(1)}ms`],
  ];
  return (
    <dl className="grid grid-cols-3 gap-2 [&>*]:min-w-0">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-xl border border-line bg-ink-1 p-3">
          <dt className="font-mono text-[10px] uppercase tracking-widest text-fg-3">{k}</dt>
          <dd className="mt-1 font-mono text-lg tabular-nums" style={{ color }}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function CompareView() {
  const router = useRouter();
  const params = useSearchParams();
  const reduce = useReducedMotion();
  const idParam = params.get("song");
  const [data, setData] = useState<CompareResponse | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const wrap = useRef<HTMLDivElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const left = useRef(new Map<number, HTMLLIElement>());
  const right = useRef(new Map<number, HTMLLIElement>());

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      let id = idParam != null ? Number(idParam) : NaN;
      if (Number.isNaN(id)) id = (await api.search(""))[0]?.id ?? 0;
      setData(await api.compare(id));
      setStatus("ready");
    } catch (e) {
      setError((e as Error).message);
      setStatus("error");
    }
  }, [idParam]);

  useEffect(() => {
    load();
  }, [load]);

  // Measure shared rows and draw curves across the gutter.
  const measure = useCallback(() => {
    if (!data || !gutter.current) return;
    const g = gutter.current.getBoundingClientRect();
    if (g.width === 0) return setLines([]);
    const out: Line[] = [];
    for (const id of data.overlap) {
      const a = left.current.get(id)?.getBoundingClientRect();
      const b = right.current.get(id)?.getBoundingClientRect();
      if (!a || !b) continue;
      const y1 = a.top + a.height / 2 - g.top;
      const y2 = b.top + b.height / 2 - g.top;
      const w = g.width;
      out.push({ id, d: `M0,${y1} C${w * 0.5},${y1} ${w * 0.5},${y2} ${w},${y2}` });
    }
    setLines(out);
  }, [data]);

  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (wrap.current) ro.observe(wrap.current);
    const t = setTimeout(measure, 900); // after row entrance animations
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [measure]);

  const overlap = new Set(data?.overlap ?? []);

  return (
    <div className="container-x pb-32 pt-28 md:pt-36">
      <header className="mb-12 grid gap-8 md:grid-cols-12 md:items-end">
        <div className="md:col-span-7">
          <p className="eyebrow mb-4">The lab · compare methods</p>
          <SplitWords text="Keywords vs. meaning." accent={["meaning."]} className="font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]" />
          <p className="mt-6 max-w-lg text-fg-2">
            Same seed, two lyric models. TF-IDF rewards exact shared words; sentence embeddings capture paraphrase and theme. Lines connect the songs both agree on.
          </p>
        </div>
        <div className="md:col-span-5">
          <SongSearch size="md" onSelect={(s) => router.push(`/compare?song=${s.id}`, { scroll: false })} />
        </div>
      </header>

      {status === "error" ? (
        <ErrorState message={error} onRetry={load} />
      ) : status === "loading" || !data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <CardSkeleton key={i} i={i} />
          ))}
        </div>
      ) : (
        <>
          <div className="surface mb-10 flex flex-col gap-6 rounded-2xl p-5 md:flex-row md:items-center">
            <CoverArt song={data.seed} className="h-20 w-20 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Seed</p>
              <h2 className="truncate font-display text-3xl font-bold tracking-tight">{data.seed.title}</h2>
              <p className="text-fg-2">
                {data.seed.artist}
                {hasGenre(data.seed.genre) && ` · ${data.seed.genre}`}
              </p>
            </div>
            <div className="text-left md:text-right">
              <p className="eyebrow">Overlap</p>
              <p className="font-display text-5xl font-extrabold tracking-tight text-violet-hover">{data.metrics.overlap_pct}%</p>
              <p className="font-mono text-xs text-fg-3">{data.overlap.length} of 10 shared</p>
            </div>
          </div>

          <div ref={wrap} className="relative grid gap-10 lg:grid-cols-[1fr_120px_1fr] lg:gap-0 [&>*]:min-w-0">
            <section aria-labelledby="col-tfidf">
              <div className="mb-4 flex items-baseline justify-between">
                <h3 id="col-tfidf" className="font-display text-2xl font-bold tracking-tight">
                  TF-IDF <span className="text-fg-3">+ cosine</span>
                </h3>
              </div>
              <Metrics m={data.metrics.tfidf} color="#9B83FF" genreKnown={hasGenre(data.seed.genre)} />
              <ol className="mt-6 space-y-2">
                {data.tfidf_results.map((s, i) => (
                  <Row
                    key={s.id}
                    s={s}
                    i={i}
                    side="left"
                    shared={overlap.has(s.id)}
                    hot={hover === s.id}
                    onHover={setHover}
                    setRef={(el) => (el ? left.current.set(s.id, el) : left.current.delete(s.id))}
                  />
                ))}
              </ol>
            </section>

            <div ref={gutter} aria-hidden className="relative hidden lg:block">
              <svg className="absolute inset-0 h-full w-full overflow-visible">
                {lines.map((l, i) => (
                  <motion.path
                    key={`${data.seed.id}-${l.id}`}
                    d={l.d}
                    fill="none"
                    stroke={hover === l.id ? "#9B83FF" : "rgba(124,92,255,0.45)"}
                    strokeWidth={hover === l.id ? 2.5 : 1.5}
                    style={{ filter: hover === l.id ? "drop-shadow(0 0 6px rgba(124,92,255,.8))" : undefined }}
                    {...drawProps({ inView: false, from: reduce ? 1 : 0, delay: 0.2 + i * 0.05 })}
                  />
                ))}
              </svg>
            </div>

            <section aria-labelledby="col-embed">
              <div className="mb-4 flex items-baseline justify-between lg:flex-row-reverse">
                <h3 id="col-embed" className="font-display text-2xl font-bold tracking-tight">
                  Embeddings <span className="text-fg-3">{data.embedding_method === "lsa-fallback" ? "(LSA)" : "(MiniLM)"}</span>
                </h3>
              </div>
              <Metrics m={data.metrics.embedding} color="#22D3EE" genreKnown={hasGenre(data.seed.genre)} />
              <ol className="mt-6 space-y-2">
                {data.embedding_results.map((s, i) => (
                  <Row
                    key={s.id}
                    s={s}
                    i={i}
                    side="right"
                    shared={overlap.has(s.id)}
                    hot={hover === s.id}
                    onHover={setHover}
                    setRef={(el) => (el ? right.current.set(s.id, el) : right.current.delete(s.id))}
                  />
                ))}
              </ol>
            </section>
          </div>
          {data.tfidf_results.length === 0 && <EmptyState />}
        </>
      )}
    </div>
  );
}
