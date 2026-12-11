"use client";

import { motion } from "framer-motion";
import { useRef } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { cn, drawProps } from "@/lib/utils";

/* ---------------------------------------------------------------- diagrams */
function CleanDiagram() {
  const tokens = [
    { t: "[Chorus]", drop: true },
    { t: "Neon", drop: false },
    { t: "lights,", drop: false },
    { t: "oh", drop: true },
    { t: "the", drop: true },
    { t: "HIGHWAY", drop: false },
    { t: "(x2)", drop: true },
    { t: "glows", drop: false },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {tokens.map((k, i) => (
        <motion.span
          key={i}
          className={cn("chip", !k.drop && "chip-glow")}
          initial={{ opacity: 1 }}
          whileInView={k.drop ? { opacity: 0.25, textDecoration: "line-through" } : { opacity: 1 }}
          transition={{ delay: 0.3 + i * 0.12, duration: 0.4 }}
          viewport={{ once: false, amount: 0.6 }}
        >
          {k.drop ? k.t : k.t.toLowerCase().replace(/[^a-z]/g, "")}
        </motion.span>
      ))}
    </div>
  );
}

function TfidfDiagram() {
  const terms = [
    ["neon", 0.82],
    ["highway", 0.71],
    ["glow", 0.54],
    ["lights", 0.33],
    ["night", 0.18],
    ["love", 0.06],
  ] as const;
  return (
    <div className="flex h-40 items-end gap-3">
      {terms.map(([t, v], i) => (
        <div key={t} className="flex flex-1 flex-col items-center gap-2">
          <span className="font-mono text-[10px] text-fg-2">{v.toFixed(2)}</span>
          <motion.div
            className={cn("w-full origin-bottom rounded-t-md", i < 3 ? "bg-violet" : "bg-fg/20")}
            style={{ height: `${v * 100}px` }}
            initial={{ scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: false, amount: 0.6 }}
            transition={{ delay: i * 0.08, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          />
          <span className="font-mono text-[10px] text-fg-2">{t}</span>
        </div>
      ))}
    </div>
  );
}

function CosineDiagram() {
  return (
    <svg viewBox="0 0 220 160" className="h-40 w-full max-w-[260px]" aria-hidden>
      <line x1="20" y1="140" x2="210" y2="140" stroke="rgba(245,247,250,.12)" />
      <line x1="20" y1="140" x2="20" y2="10" stroke="rgba(245,247,250,.12)" />
      <motion.line x1="20" y1="140" x2="190" y2="60" stroke="#F5F7FA" strokeWidth="2.5" strokeLinecap="round"
        {...drawProps()} />
      <motion.line x1="20" y1="140" x2="150" y2="25" stroke="#7C5CFF" strokeWidth="2.5" strokeLinecap="round"
        {...drawProps({ delay: 0.25 })} />
      <motion.path d="M 75 114 A 60 60 0 0 0 64 99" fill="none" stroke="#22D3EE" strokeWidth="2"
        {...drawProps({ delay: 0.9, duration: 0.5 })} />
      <text x="84" y="104" className="fill-data-cyan font-mono text-[11px]">θ</text>
      <text x="150" y="80" className="fill-fg-2 font-mono text-[10px]">seed</text>
      <text x="120" y="20" className="fill-violet-hover font-mono text-[10px]">match</text>
      <text x="110" y="132" className="fill-fg font-mono text-[11px]">cos θ = 0.82</text>
    </svg>
  );
}

function HybridDiagram() {
  const rows = [
    { label: "lyrics", v: 0.71, w: "× 0.6", color: "#7C5CFF" },
    { label: "sound", v: 0.88, w: "× 0.4", color: "#22D3EE" },
  ];
  return (
    <div className="space-y-4">
      {rows.map((r, i) => (
        <div key={r.label} className="flex items-center gap-3">
          <span className="w-14 font-mono text-[10px] uppercase tracking-widest text-fg-2">{r.label}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-fg/[0.06]">
            <motion.div className="h-full origin-left rounded-full" style={{ backgroundColor: r.color }}
              initial={{ scaleX: 0 }} whileInView={{ scaleX: r.v }} viewport={{ amount: 0.6 }} transition={{ duration: 0.9, delay: i * 0.2 }} />
          </div>
          <span className="w-12 font-mono text-xs text-fg-2">{r.w}</span>
        </div>
      ))}
      <div className="flex items-center gap-3 border-t border-line pt-4">
        <span className="w-14 font-mono text-[10px] uppercase tracking-widest text-fg">hybrid</span>
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-fg/[0.06]">
          <motion.div className="h-full origin-left rounded-full bg-gradient-to-r from-violet to-data-cyan"
            initial={{ scaleX: 0 }} whileInView={{ scaleX: 0.778 }} viewport={{ amount: 0.6 }} transition={{ duration: 1, delay: 0.5 }} />
        </div>
        <span className="w-12 font-mono text-sm text-fg">0.78</span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- steps */
const STEPS = [
  {
    n: "01",
    title: "Clean lyrics",
    body: "Strip section tags, ad-libs and punctuation. Lowercase everything, drop stop words. What's left is pure meaning.",
    code: `re.sub(r"\\[.*?\\]|\\(.*?\\)", " ", text)\ntext = re.sub(r"[^a-z\\s]", " ", text.lower())`,
    Diagram: CleanDiagram,
  },
  {
    n: "02",
    title: "TF-IDF vectors",
    body: "Each song becomes a 5,000-dimensional vector. Words that are frequent in this song but rare across the catalogue weigh the most.",
    code: `vec = TfidfVectorizer(stop_words="english",\n                      max_features=5000)\nX = vec.fit_transform(df.clean)`,
    Diagram: TfidfDiagram,
  },
  {
    n: "03",
    title: "Cosine similarity",
    body: "Two songs are close when their vectors point the same way, regardless of length. Smaller angle, stronger resonance.",
    code: `lyric = X @ X[seed].T        # rows are L2-normed\naudio = A @ A[seed]          # MinMax-scaled features`,
    Diagram: CosineDiagram,
  },
  {
    n: "04",
    title: "Hybrid score",
    body: "Blend what a song says with how it sounds. You control the mix with the Lyrics ↔ Sound slider.",
    code: `hybrid = w * lyric + (1 - w) * audio\ntop = hybrid.argsort()[::-1][1:11]`,
    Diagram: HybridDiagram,
  },
];

function StepCard({ step, i }: { step: (typeof STEPS)[number]; i: number }) {
  const { Diagram } = step;
  return (
    <article
      className="surface relative flex w-full shrink-0 flex-col gap-8 overflow-hidden rounded-2xl p-6 md:p-10 lg:h-[72vh] lg:w-[min(78vw,1000px)] lg:flex-row lg:items-stretch"
      aria-labelledby={`step-${i}`}
    >
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-violet/15 blur-[90px]" />
      <div className="flex flex-1 flex-col justify-between gap-6">
        <div>
          <span className="font-mono text-sm text-violet-hover">{step.n} / 04</span>
          <h3 id={`step-${i}`} className="mt-4 font-display text-4xl font-bold tracking-[-0.03em] md:text-6xl">
            {step.title}
          </h3>
          <p className="mt-4 max-w-md text-fg-2 md:text-lg">{step.body}</p>
        </div>
        <pre className="overflow-x-auto rounded-xl border border-line bg-ink p-4 font-mono text-xs leading-relaxed text-fg-2 md:text-[13px]">
          <code>{step.code}</code>
        </pre>
      </div>
      <div className="flex flex-1 items-center justify-center rounded-xl border border-line bg-ink/60 p-6 md:p-10">
        <div className="w-full">
          <Diagram />
        </div>
      </div>
    </article>
  );
}

export function HowItWorks({ standalone = false }: { standalone?: boolean }) {
  // React owns `root` and never sees it move. GSAP pins `section` (inside root), so the
  // .pin-spacer it inserts lives below root and is reverted by useGSAP before unmount.
  const root = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        const el = track.current!;
        const distance = () => el.scrollWidth - window.innerWidth + 80;
        gsap.to(el, {
          x: () => -distance(),
          ease: "none",
          scrollTrigger: {
            trigger: section.current,
            start: "top top",
            end: () => `+=${distance()}`,
            pin: section.current,
            pinSpacing: true, // reserve the horizontal-scroll distance so the next section follows the pin
            scrub: 0.8,
            invalidateOnRefresh: true,
            onUpdate: (st) => bar.current && (bar.current.style.transform = `scaleX(${st.progress})`),
          },
        });
      });
    },
    { scope: root },
  );

  return (
    <div ref={root}>
    <section ref={section} aria-labelledby="hiw-title" className="relative overflow-hidden py-24 lg:flex lg:h-screen lg:flex-col lg:justify-center lg:py-0">
      <div className="container-x mb-10 flex items-end justify-between gap-6 lg:mb-12">
        <div>
          <p className="eyebrow mb-4">How it works</p>
          <h2 id="hiw-title" className={cn("font-display font-bold tracking-[-0.04em]", standalone ? "text-hero" : "text-h2")}>
            Four steps from words to <span className="text-sweep">feeling</span>.
          </h2>
        </div>
        <div className="hidden h-px w-48 origin-left bg-fg/10 lg:block">
          <div ref={bar} className="h-px origin-left scale-x-0 bg-violet" />
        </div>
      </div>
      <div
        ref={track}
        className="flex flex-col gap-6 px-5 will-change-transform md:px-10 lg:flex-row lg:gap-8 lg:pl-[max(40px,calc((100vw-1400px)/2+40px))]"
      >
        {STEPS.map((s, i) => (
          <StepCard key={s.n} step={s} i={i} />
        ))}
      </div>
    </section>
    </div>
  );
}
