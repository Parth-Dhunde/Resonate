import type { Metadata } from "next";
import { HowItWorks } from "@/components/home/HowItWorks";
import { Reveal } from "@/components/motion/Reveal";

export const metadata: Metadata = { title: "How it works" };

const EXTRAS = [
  {
    k: "Audio vector",
    v: "danceability, energy, valence, acousticness, tempo, speechiness, instrumentalness, liveness: MinMax-scaled, mean-centred, cosine.",
  },
  { k: "Shared keywords", v: "Top terms by tfidf_seed × tfidf_match. The words that both songs lean on hardest." },
  { k: "Mood queries", v: "Expanded with a small mood lexicon, then TF-IDF (65%) blended with sentence-embedding similarity (35%)." },
  { k: "Universe", v: "LSA (TruncatedSVD) → KMeans for clusters, t-SNE for the 2D layout. The map shows the most-played songs; clusters cover the whole catalogue." },
  { k: "Search at scale", v: "Embeddings are searched through an HNSW nearest-neighbour index, so lookups stay fast across hundreds of thousands of songs." },
  { k: "Previews", v: "Album art and 30-second previews come from Apple’s iTunes Search API, with Deezer as a fallback, matched on artist and title. No confident match, no preview: the generated cover stays." },
];

export default function HowItWorksPage() {
  return (
    <div className="pt-20">
      <HowItWorks standalone />
      <section className="container-x py-24">
        <p className="eyebrow mb-8">Under the hood</p>
        <dl className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-2">
          {EXTRAS.map((e, i) => (
            <Reveal key={e.k} delay={i * 0.06} className="bg-ink p-8">
              <dt className="font-display text-2xl font-bold tracking-tight">{e.k}</dt>
              <dd className="mt-3 text-fg-2">{e.v}</dd>
            </Reveal>
          ))}
        </dl>
      </section>
    </div>
  );
}
