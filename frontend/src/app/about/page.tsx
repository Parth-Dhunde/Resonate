import type { Metadata } from "next";
import { Parallax, Reveal, SplitWords } from "@/components/motion/Reveal";

export const metadata: Metadata = { title: "About & dataset" };

const DATASETS = [
  {
    name: "Spotify Million Song Dataset",
    src: "Kaggle",
    href: "https://www.kaggle.com/datasets/notshrirang/spotify-million-song-dataset",
    use: "Song lyrics, used only to fit TF-IDF and embedding models. Never displayed.",
  },
  {
    name: "Spotify Tracks Dataset",
    src: "Kaggle",
    href: "https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset",
    use: "Genre plus audio features: danceability, energy, valence, acousticness, tempo and more.",
  },
];

const STACK = [
  ["Frontend", "Next.js 14 · TypeScript · Tailwind CSS"],
  ["Motion", "Framer Motion · GSAP ScrollTrigger · Lenis"],
  ["Viz", "D3 (zoom, quadtree) · Canvas 2D · SVG"],
  ["API", "FastAPI · Uvicorn"],
  ["NLP", "scikit-learn TF-IDF · sentence-transformers MiniLM-L6-v2"],
  ["ML", "MinMaxScaler · KMeans · t-SNE · joblib cache"],
];

// Placeholder team: replace with your own names and roles.
const TEAM = [
  { name: "Your Name", role: "NLP & backend" },
  { name: "Teammate", role: "Frontend & motion" },
  { name: "Teammate", role: "Data & evaluation" },
];

export default function AboutPage() {
  return (
    <div className="container-x relative pb-24 pt-28 md:pt-36">
      <Parallax speed={0.4} className="pointer-events-none absolute right-0 top-40 h-96 w-96 rounded-full bg-violet/15 blur-[120px]" />
      <p className="eyebrow mb-4">About</p>
      <SplitWords
        text="Built to hear what songs mean."
        accent={["mean."]}
        className="max-w-5xl font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]"
      />
      <Reveal className="mt-8 max-w-2xl text-lg text-fg-2">
        Resonate pairs what a song says with how it sounds. Lyrics become TF-IDF vectors and sentence embeddings; audio becomes a scaled feature vector; cosine similarity does the rest. Out of respect for
        artists and rights holders, the interface never shows lyrics: only extracted keywords, scores and metadata.
      </Reveal>

      <section aria-labelledby="data-title" className="mt-24">
        <h2 id="data-title" className="eyebrow mb-6">
          Datasets
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {DATASETS.map((d, i) => (
            <Reveal key={d.name} delay={i * 0.08}>
              <a href={d.href} target="_blank" rel="noreferrer" className="surface group block h-full rounded-2xl p-8 transition-colors hover:border-violet/50">
                <span className="font-mono text-xs text-violet-hover">{d.src} ↗</span>
                <h3 className="mt-3 font-display text-3xl font-bold tracking-tight">{d.name}</h3>
                <p className="mt-3 text-fg-2">{d.use}</p>
              </a>
            </Reveal>
          ))}
        </div>
      </section>

      <section aria-labelledby="stack-title" className="mt-24 grid gap-8 md:grid-cols-12">
        <h2 id="stack-title" className="font-display text-h2 font-bold md:col-span-4">
          Tech stack
        </h2>
        <dl className="md:col-span-8">
          {STACK.map(([k, v], i) => (
            <Reveal key={k} delay={i * 0.04} className="flex flex-col gap-1 border-b border-line py-5 md:flex-row md:items-baseline md:gap-8">
              <dt className="eyebrow w-32 shrink-0">{k}</dt>
              <dd className="font-display text-xl font-semibold tracking-tight md:text-2xl">{v}</dd>
            </Reveal>
          ))}
        </dl>
      </section>

      <section aria-labelledby="team-title" className="mt-24">
        <h2 id="team-title" className="font-display text-h2 font-bold">
          Team
        </h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {TEAM.map((m, i) => (
            <Reveal key={i} delay={i * 0.08}>
              <div className="surface flex items-center gap-4 rounded-2xl p-5">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-violet to-data-cyan font-display text-lg font-bold">
                  {m.name
                    .split(" ")
                    .map((w) => w[0])
                    .join("")}
                </span>
                <span>
                  <span className="block font-semibold">{m.name}</span>
                  <span className="block text-sm text-fg-2">{m.role}</span>
                </span>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
    </div>
  );
}
