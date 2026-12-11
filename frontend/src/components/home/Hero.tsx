"use client";

import { motion, useReducedMotion } from "framer-motion";
import { AudioWaveform, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SplitWords } from "@/components/motion/Reveal";
import { SongSearch } from "@/components/song/SongSearch";
import { Button } from "@/components/ui/Button";
import { api, type Health } from "@/lib/api";

// Heavy visual: lazy-loaded client-only.
const WaveField = dynamic(() => import("./WaveField"), { ssr: false });

export function Hero() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [stats, setStats] = useState<Health | null>(null);

  useEffect(() => {
    api.health().then(setStats).catch(() => {});
  }, []);

  return (
    <section aria-labelledby="hero-title" className="relative flex min-h-[100svh] flex-col justify-center overflow-hidden pb-16 pt-28">
      <WaveField className="absolute inset-0 h-full w-full" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[60vh] w-[70vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet/20 blur-[140px]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-ink to-transparent" />

      <div className="container-x relative">
        <motion.p
          className="eyebrow mb-6 flex items-center gap-3"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.1 }}
        >
          <span className="h-px w-10 bg-violet" /> NLP song similarity engine
        </motion.p>

        <SplitWords
          text="Find songs that resonate."
          accent={["resonate"]}
          className="max-w-[12ch] font-display text-hero font-extrabold"
        />

        <div className="mt-10 grid gap-10 md:grid-cols-12 md:items-end">
          <motion.p
            className="text-lg text-fg-2 md:col-span-4 md:text-xl"
            initial={{ opacity: 0, y: reduce ? 0 : 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7, duration: 0.8 }}
          >
            Pick a track you love. We read what it says and listen to how it moves, then surface the songs that{" "}
            <em className="not-italic text-fg">feel the same</em>.
          </motion.p>

          <motion.div
            className="md:col-span-7 md:col-start-6"
            initial={{ opacity: 0, y: reduce ? 0 : 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.85, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          >
            <SongSearch onSelect={(s) => setTimeout(() => router.push(`/discover?song=${s.id}`), 450)} />
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="/discover">
                <AudioWaveform size={18} /> Find similar songs
              </Button>
              <Button href="/mood" variant="ghost">
                <Sparkles size={18} /> Search by mood
              </Button>
            </div>
          </motion.div>
        </div>

        <motion.dl
          className="mt-16 grid max-w-xl grid-cols-3 gap-6 border-t border-line pt-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: stats ? 1 : 0.4 }}
          transition={{ delay: 1.1 }}
        >
          {[
            ["songs", stats?.songs],
            ["terms", stats?.vocabulary],
            ["clusters", stats?.clusters],
          ].map(([k, v]) => (
            <div key={k as string}>
              <dt className="eyebrow">{k}</dt>
              <dd className="mt-1 font-mono text-2xl tabular-nums md:text-3xl">{v != null ? Number(v).toLocaleString() : "—"}</dd>
            </div>
          ))}
        </motion.dl>
      </div>
    </section>
  );
}
