"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Parallax, Reveal, SplitWords } from "@/components/motion/Reveal";
import { TiltCard } from "@/components/motion/TiltCard";
import { cn } from "@/lib/utils";

const MOODS = [
  "sad rainy night songs",
  "confident gym energy",
  "neon highway at 2am",
  "slow sunday morning",
  "summer road trip",
  "angry and unstoppable",
  "floating in the ocean",
];

export function MoodMarquee() {
  return (
    <div className="relative overflow-hidden border-y border-line py-6" aria-hidden>
      <div className="flex w-max animate-marquee gap-10 whitespace-nowrap font-display text-4xl font-bold tracking-tight text-fg/15 md:text-6xl">
        {[...MOODS, ...MOODS].map((m, i) => (
          <span key={i} className="flex items-center gap-10">
            {m}
            <span className="h-3 w-3 rounded-full bg-violet/60" />
          </span>
        ))}
      </div>
    </div>
  );
}

const FEATURES = [
  {
    href: "/discover",
    n: "01",
    title: "Discover",
    body: "Ten songs that resonate with yours. Tune the blend of lyrics and sound, and watch the ranking reshuffle live.",
    span: "md:col-span-7 md:row-span-2",
    accent: "#7C5CFF",
  },
  { href: "/mood", n: "02", title: "Mood search", body: "Describe a feeling. We'll find the songs that say it.", span: "md:col-span-5", accent: "#F472B6" },
  { href: "/universe", n: "03", title: "Song universe", body: "The most-played songs, mapped by meaning. Zoom into the clusters.", span: "md:col-span-5", accent: "#22D3EE" },
  {
    href: "/compare",
    n: "04",
    title: "Compare",
    body: "TF-IDF vs. transformer embeddings, side by side. See where they agree.",
    span: "md:col-span-12",
    accent: "#FACC15",
  },
];

export function Features() {
  return (
    <section aria-labelledby="features-title" className="container-x relative py-32">
      <Parallax speed={0.35} className="pointer-events-none absolute -left-32 top-20 h-80 w-80 rounded-full bg-violet/20 blur-[120px]" />
      <Parallax speed={0.6} className="pointer-events-none absolute right-10 top-1/2 h-40 w-40 rounded-full border border-violet/30" />

      <div className="mb-16 grid gap-6 md:grid-cols-12">
        <p className="eyebrow md:col-span-3">What you can do</p>
        <SplitWords
          as="h2"
          inView
          text="Lyrics tell you what. Audio tells you how. We measure both."
          className="font-display text-h2 font-bold md:col-span-9"
        />
      </div>

      <div className="grid gap-4 md:auto-rows-[260px] md:grid-cols-12">
        {FEATURES.map((f, i) => (
          <Reveal key={f.href} delay={i * 0.08} className={cn(f.span)}>
            <Link href={f.href} className="block h-full rounded-2xl">
              <TiltCard className="surface group flex h-full min-h-[220px] flex-col justify-between overflow-hidden rounded-2xl p-6 md:p-8">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full opacity-30 blur-[80px] transition-opacity duration-500 group-hover:opacity-60"
                  style={{ background: f.accent }}
                />
                <div className="flex items-start justify-between">
                  <span className="font-mono text-sm" style={{ color: f.accent }}>
                    {f.n}
                  </span>
                  <ArrowUpRight className="text-fg-2 transition-transform duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-fg" />
                </div>
                <div>
                  <h3 className="font-display text-3xl font-bold tracking-[-0.03em] md:text-5xl">{f.title}</h3>
                  <p className="mt-3 max-w-md text-fg-2">{f.body}</p>
                </div>
              </TiltCard>
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function ClosingCta() {
  return (
    <section className="container-x relative py-24 text-center">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto h-64 max-w-3xl -translate-y-1/2 rounded-full bg-violet/20 blur-[120px]" />
      <SplitWords
        as="h2"
        inView
        text="Your next favourite song is already out there."
        className="relative mx-auto max-w-4xl font-display text-[clamp(2.5rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]"
      />
      <Reveal delay={0.3} className="relative mt-10 flex justify-center">
        <Link
          href="/discover"
          className="inline-flex h-14 items-center gap-2 rounded-full bg-violet px-8 font-semibold text-white shadow-[0_10px_40px_-10px_rgba(124,92,255,0.8)] transition-colors hover:bg-violet-hover"
        >
          Start resonating <ArrowUpRight size={18} />
        </Link>
      </Reveal>
    </section>
  );
}
