"use client";

import { quadtree, select, zoom, zoomIdentity, type Quadtree, type ZoomBehavior, type ZoomTransform } from "d3";
import { AnimatePresence, motion } from "framer-motion";
import { Crosshair, Eye, EyeOff, Minus, Plus, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListenLinks } from "@/components/player/ListenLinks";
import { PlayButton } from "@/components/player/PlayButton";
import { SongArt } from "@/components/song/CoverArt";
import { EqLoader, ErrorState } from "@/components/ui/States";
import { api, type ClusterPoint, type ClustersResponse, type Song } from "@/lib/api";
import { clusterColor, cn, hasGenre } from "@/lib/utils";

type P = ClusterPoint & { px: number; py: number };

export default function UniverseMap() {
  const [data, setData] = useState<ClustersResponse | null>(null);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [hover, setHover] = useState<{ p: P; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<Song | null>(null);
  const [selLoading, setSelLoading] = useState(false);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tRef = useRef<ZoomTransform>(zoomIdentity);
  const zoomRef = useRef<ZoomBehavior<HTMLCanvasElement, unknown> | null>(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const introRef = useRef(0);
  const selIdRef = useRef<number | null>(null);
  const reduce = useRef(false);

  const load = useCallback(() => {
    setError("");
    api.clusters().then(setData).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    load();
  }, [load]);

  // Project to a square world space (0..1000) so zoom math is resolution independent.
  const points: P[] = useMemo(() => (data ? data.points.map((p) => ({ ...p, px: 500 + p.x * 460, py: 500 + p.y * 460 })) : []), [data]);
  const visible = useMemo(() => points.filter((p) => !hidden.has(p.cluster)), [points, hidden]);
  const tree: Quadtree<P> = useMemo(() => quadtree<P>().x((d) => d.px).y((d) => d.py).addAll(visible), [visible]);
  const centroids = useMemo(() => {
    if (!data) return [];
    return data.clusters.map((c) => {
      const ps = points.filter((p) => p.cluster === c.id);
      const mx = ps.reduce((a, p) => a + p.px, 0) / Math.max(1, ps.length);
      const my = ps.reduce((a, p) => a + p.py, 0) / Math.max(1, ps.length);
      return { ...c, mx, my };
    });
  }, [data, points]);

  /** world → screen base transform (fit world square into the canvas). */
  const base = useCallback(() => {
    const { w, h } = sizeRef.current;
    const s = Math.min(w, h) / 1000;
    return { s, ox: (w - 1000 * s) / 2, oy: (h - 1000 * s) / 2 };
  }, []);

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const { w, h, dpr } = sizeRef.current;
    const t = tRef.current;
    const { s, ox, oy } = base();
    const k = introRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const toScreen = (x: number, y: number) => t.apply([ox + x * s, oy + y * s]);
    const r = Math.max(1.6, Math.min(6, 2.2 * Math.sqrt(t.k)));
    const hov = hover?.p.id;

    for (const p of visible) {
      const ix = 500 + (p.px - 500) * k;
      const iy = 500 + (p.py - 500) * k;
      const [x, y] = toScreen(ix, iy);
      if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
      ctx.globalAlpha = 0.85 * k + 0.1;
      ctx.fillStyle = clusterColor(p.cluster);
      ctx.beginPath();
      ctx.arc(x, y, p.id === hov || p.id === selIdRef.current ? r * 2.2 : r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // highlight ring for hovered / selected
    for (const id of [hov, selIdRef.current]) {
      const p = id != null ? visible.find((q) => q.id === id) : undefined;
      if (!p) continue;
      const [x, y] = toScreen(p.px, p.py);
      ctx.strokeStyle = "#F5F7FA";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // cluster labels
    if (k > 0.95) {
      const fam = getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";
      ctx.font = `600 12px ${fam}, monospace`;
      ctx.textAlign = "center";
      for (const cl of centroids) {
        if (hidden.has(cl.id)) continue;
        const [x, y] = toScreen(cl.mx, cl.my);
        const label = cl.label.toUpperCase();
        const tw = ctx.measureText(label).width + 20;
        ctx.fillStyle = "rgba(11,13,16,0.75)";
        ctx.strokeStyle = clusterColor(cl.id);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x - tw / 2, y - 13, tw, 26, 13);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#F5F7FA";
        ctx.fillText(label, x, y + 4);
      }
    }
  }, [base, visible, centroids, hidden, hover]);

  // Resize + zoom setup.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !data) return;
    const resize = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { w: r.width, h: r.height, dpr };
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    resize();

    const z = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.7, 16])
      .on("zoom", (e) => {
        tRef.current = e.transform;
        draw();
      });
    zoomRef.current = z;
    select(c).call(z).on("dblclick.zoom", null);
    return () => {
      ro.disconnect();
      select(c).on(".zoom", null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Intro: points expand outward from the centre.
  useEffect(() => {
    if (!data) return;
    if (reduce.current) {
      introRef.current = 1;
      draw();
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 1400);
      introRef.current = 1 - Math.pow(1 - p, 4);
      draw();
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(draw, [draw]);

  const pick = (clientX: number, clientY: number) => {
    const c = canvas.current!;
    const rect = c.getBoundingClientRect();
    const [sx, sy] = tRef.current.invert([clientX - rect.left, clientY - rect.top]);
    const { s, ox, oy } = base();
    const wx = (sx - ox) / s;
    const wy = (sy - oy) / s;
    const radius = 14 / (s * tRef.current.k);
    return { p: tree.find(wx, wy, radius), x: clientX - rect.left, y: clientY - rect.top };
  };

  const open = async (id: number) => {
    selIdRef.current = id;
    setSelLoading(true);
    draw();
    try {
      setSelected(await api.song(id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSelLoading(false);
    }
  };

  const zoomBy = (f: number) => {
    const c = canvas.current;
    if (c && zoomRef.current) select(c).transition().duration(reduce.current ? 0 : 500).call(zoomRef.current.scaleBy, f);
  };
  const reset = () => {
    const c = canvas.current;
    if (c && zoomRef.current) select(c).transition().duration(reduce.current ? 0 : 750).call(zoomRef.current.transform, zoomIdentity);
  };
  const focusCluster = (id: number) => {
    const c = canvas.current;
    const z = zoomRef.current;
    if (!c || !z) return;
    const ps = points.filter((p) => p.cluster === id);
    if (!ps.length) return;
    const { s, ox, oy } = base();
    const xs = ps.map((p) => ox + p.px * s);
    const ys = ps.map((p) => oy + p.py * s);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const { w, h } = sizeRef.current;
    const k = Math.min(10, 0.8 / Math.max((x1 - x0) / w, (y1 - y0) / h));
    const tx = w / 2 - k * ((x0 + x1) / 2);
    const ty = h / 2 - k * ((y0 + y1) / 2);
    setHidden((hd) => {
      const n = new Set(hd);
      n.delete(id);
      return n;
    });
    select(c).transition().duration(reduce.current ? 0 : 900).call(z.transform, zoomIdentity.translate(tx, ty).scale(k));
  };

  if (error && !data) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <EqLoader label="Mapping the universe…" className="min-h-[60vh] justify-center" />;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div ref={wrap} className="surface relative h-[70svh] min-h-[420px] overflow-hidden rounded-2xl">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(124,92,255,0.12),transparent_60%)]" />
        <canvas
          ref={canvas}
          tabIndex={0}
          role="img"
          aria-label={`Scatter map of ${data.points.length} songs in ${data.clusters.length} clusters. Drag to pan, scroll or use plus and minus keys to zoom, arrow keys to pan.`}
          className="relative h-full w-full touch-none"
          data-lenis-prevent
          onPointerMove={(e) => {
            const h = pick(e.clientX, e.clientY);
            setHover(h.p ? { p: h.p, x: h.x, y: h.y } : null);
          }}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            const h = pick(e.clientX, e.clientY);
            if (h.p) open(h.p.id);
          }}
          onKeyDown={(e) => {
            const c = canvas.current!;
            const z = zoomRef.current!;
            const pan = (dx: number, dy: number) => select(c).call(z.translateBy, dx / tRef.current.k, dy / tRef.current.k);
            if (e.key === "+" || e.key === "=") zoomBy(1.4);
            else if (e.key === "-") zoomBy(1 / 1.4);
            else if (e.key === "0") reset();
            else if (e.key === "ArrowLeft") pan(40, 0);
            else if (e.key === "ArrowRight") pan(-40, 0);
            else if (e.key === "ArrowUp") pan(0, 40);
            else if (e.key === "ArrowDown") pan(0, -40);
            else return;
            e.preventDefault();
          }}
        />
        <AnimatePresence>
          {hover && (
            <motion.div
              key={hover.p.id}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
              className="glass pointer-events-none absolute z-10 rounded-xl px-3 py-2"
              style={{ left: Math.min(hover.x + 14, (sizeRef.current.w || 0) - 200), top: hover.y + 14 }}
            >
              <p className="text-sm font-semibold">{hover.p.title}</p>
              <p className="text-xs text-fg-2">
                {hover.p.artist}
                {hasGenre(hover.p.genre) && (
                  <>
                    {" · "}
                    <span className="font-mono" style={{ color: clusterColor(hover.p.cluster) }}>
                      {hover.p.genre}
                    </span>
                  </>
                )}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="absolute bottom-4 left-4 flex gap-2">
          {[
            { icon: Plus, label: "Zoom in", fn: () => zoomBy(1.5) },
            { icon: Minus, label: "Zoom out", fn: () => zoomBy(1 / 1.5) },
            { icon: RotateCcw, label: "Reset view", fn: reset },
          ].map(({ icon: Icon, label, fn }) => (
            <button key={label} onClick={fn} aria-label={label} className="glass grid h-10 w-10 place-items-center rounded-full transition-colors hover:border-violet/60">
              <Icon size={16} />
            </button>
          ))}
        </div>
        <p className="absolute right-4 top-4 hidden font-mono text-[10px] uppercase tracking-widest text-fg-3 md:block">t-SNE · KMeans k={data.clusters.length}</p>
      </div>

      <aside className="flex flex-col gap-4">
        <div className="surface rounded-2xl p-4">
          <p className="eyebrow mb-3">Clusters</p>
          <ul className="space-y-1">
            {data.clusters.map((c) => {
              const off = hidden.has(c.id);
              return (
                <li key={c.id} className="flex items-center gap-1">
                  <button
                    onClick={() =>
                      setHidden((h) => {
                        const n = new Set(h);
                        if (n.has(c.id)) n.delete(c.id);
                        else n.add(c.id);
                        return n;
                      })
                    }
                    aria-pressed={!off}
                    aria-label={`${off ? "Show" : "Hide"} cluster ${c.label}`}
                    className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-fg/[0.04]", off && "opacity-40")}
                  >
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: clusterColor(c.id), boxShadow: off ? "none" : `0 0 10px ${clusterColor(c.id)}` }} />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{c.label}</span>
                    <span className="font-mono text-[10px] text-fg-3">{c.size}</span>
                    {off ? <EyeOff size={12} className="text-fg-3" /> : <Eye size={12} className="text-fg-3" />}
                  </button>
                  <button onClick={() => focusCluster(c.id)} aria-label={`Zoom to cluster ${c.label}`} className="grid h-8 w-8 place-items-center rounded-lg text-fg-3 transition-colors hover:text-fg">
                    <Crosshair size={13} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <AnimatePresence mode="wait">
          {(selected || selLoading) && (
            <motion.div
              key={selected?.id ?? "loading"}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="surface relative rounded-2xl p-4"
              aria-live="polite"
            >
              {selLoading || !selected ? (
                <EqLoader label="Loading song…" className="py-6" />
              ) : (
                <>
                  <button
                    onClick={() => {
                      setSelected(null);
                      selIdRef.current = null;
                      draw();
                    }}
                    aria-label="Close song panel"
                    className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full border border-line"
                  >
                    <X size={14} />
                  </button>
                  <div className="relative">
                    <SongArt song={selected} size="xl" sizes="360px" className="aspect-[2/1] w-full" />
                    <PlayButton song={selected} size={44} className="absolute bottom-3 right-3" />
                  </div>
                  <h2 className="mt-4 font-display text-2xl font-bold tracking-tight">{selected.title}</h2>
                  <p className="text-sm text-fg-2">
                    {selected.artist}
                    {hasGenre(selected.genre) && ` · ${selected.genre}`}
                  </p>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {selected.keywords.slice(0, 6).map((k) => (
                      <li key={k} className="chip !py-0.5 text-[11px]">
                        {k}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={`/discover?song=${selected.id}`}
                    className="mt-4 flex h-11 items-center justify-center rounded-full bg-violet text-sm font-semibold text-white transition-colors hover:bg-violet-hover"
                  >
                    Find similar songs
                  </Link>
                  <ListenLinks title={selected.title} artist={selected.artist} songId={selected.id} compact className="mt-4" />
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </aside>
    </div>
  );
}
