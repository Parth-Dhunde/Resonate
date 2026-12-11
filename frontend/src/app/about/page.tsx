import type { Metadata } from "next";
import Link from "next/link";
import { Parallax, Reveal, SplitWords } from "@/components/motion/Reveal";

export const metadata: Metadata = {
  title: "About",
  description: "What Resonate does, how to use it, how it treats your privacy, and the data behind it.",
};

const STEPS = [
  {
    n: "01",
    title: "Pick a song you love",
    body: "Search by title or artist. The most-played songs come up first.",
  },
  {
    n: "02",
    title: "Tune the blend",
    body: "Slide between what a song says and how it sounds. The ten closest matches re-rank as you drag, and each one shows the words it shares with yours.",
  },
  {
    n: "03",
    title: "Listen and keep going",
    body: "Play a 30-second preview, open the song in your music app, or start again from any match. Not sure what you want? Describe a mood instead.",
  },
];

const CREDITS = [
  {
    name: "Genius Song Lyrics",
    by: "Kaggle · carlosgdcj",
    href: "https://www.kaggle.com/datasets/carlosgdcj/genius-song-lyrics-with-language-information",
    use: "Most of the catalogue: titles, artists, genre tags and view counts. English songs only.",
  },
  {
    name: "Spotify Million Song Dataset",
    by: "Kaggle · notshrirang",
    href: "https://www.kaggle.com/datasets/notshrirang/spotify-million-song-dataset",
    use: "More songs, merged in and deduplicated.",
  },
  {
    name: "Spotify Tracks Dataset",
    by: "Kaggle · maharshipandya",
    href: "https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset",
    use: "Genre and audio features (energy, danceability, mood, tempo) for the songs it covers.",
  },
  {
    name: "iTunes Search API",
    by: "Apple",
    href: "https://performance-partners.apple.com/search-api",
    use: "Album artwork, 30-second previews and Apple Music links.",
  },
  {
    name: "Deezer API",
    by: "Deezer",
    href: "https://developers.deezer.com/api",
    use: "Artwork and previews for songs Apple doesn't have, where Deezer is available.",
  },
];

export default function AboutPage() {
  return (
    <div className="container-x relative pb-24 pt-28 md:pt-36">
      <Parallax speed={0.4} className="pointer-events-none absolute right-0 top-40 h-96 w-96 rounded-full bg-violet/15 blur-[120px]" />
      <p className="eyebrow mb-4">About Resonate</p>
      <SplitWords
        text="Find songs that feel the same."
        accent={["feel"]}
        className="max-w-5xl font-display text-[clamp(2.75rem,7vw,6rem)] font-extrabold leading-[0.95] tracking-[-0.045em]"
      />
      <Reveal className="mt-8 max-w-2xl text-lg text-fg-2">
        Resonate recommends music by meaning. It reads what a song is about and listens to how it moves, then finds the songs closest to it on
        both. Every recommendation shows its reasons: the words two songs share and how closely they sound alike.
      </Reveal>

      <section aria-labelledby="use-title" className="mt-24">
        <h2 id="use-title" className="font-display text-h2 font-bold">
          How to use it
        </h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.n} className="list-none">
              <Reveal delay={i * 0.08} className="surface h-full rounded-2xl p-8">
                <span className="font-mono text-sm text-violet-hover">{s.n}</span>
                <h3 className="mt-3 font-display text-2xl font-bold tracking-tight">{s.title}</h3>
                <p className="mt-3 text-fg-2">{s.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
        <Reveal className="mt-8 flex flex-wrap gap-3">
          <Link href="/discover" className="inline-flex h-12 items-center rounded-full bg-violet px-6 text-sm font-semibold text-white transition-colors hover:bg-violet-hover">
            Start with a song
          </Link>
          <Link href="/mood" className="inline-flex h-12 items-center rounded-full border border-line px-6 text-sm font-semibold transition-colors hover:border-violet/60">
            Search by mood
          </Link>
        </Reveal>
      </section>

      <section id="privacy" aria-labelledby="privacy-title" className="mt-24 grid scroll-mt-28 gap-8 md:grid-cols-12">
        <h2 id="privacy-title" className="font-display text-h2 font-bold md:col-span-4">
          Privacy
        </h2>
        <div className="space-y-4 text-fg-2 md:col-span-8">
          <Reveal>
            <p>
              No accounts, no cookies, no analytics. Searches and mood descriptions are used only to answer that request. Resonate keeps no history
              or profile of you, beyond the standard request logs any web server keeps.
            </p>
          </Reveal>
          <Reveal delay={0.05}>
            <p>
              Album art and previews load directly from Apple (iTunes) or Deezer. &ldquo;Listen on&rdquo; and Genius links take you to those services, where their
              own privacy policies apply.
            </p>
          </Reveal>
          <Reveal delay={0.1}>
            <p>
              Out of respect for artists and songwriters, Resonate never shows lyrics. You&rsquo;ll see only extracted keywords, scores and
              metadata. To read a song&rsquo;s words, follow its Genius link.
            </p>
          </Reveal>
        </div>
      </section>

      <section aria-labelledby="credits-title" className="mt-24">
        <h2 id="credits-title" className="font-display text-h2 font-bold">
          Credits
        </h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {CREDITS.map((d, i) => (
            <Reveal key={d.name} delay={i * 0.06}>
              <a href={d.href} target="_blank" rel="noopener noreferrer" className="surface group block h-full rounded-2xl p-8 transition-colors hover:border-violet/50">
                <span className="font-mono text-xs text-violet-hover">{d.by} ↗</span>
                <h3 className="mt-3 font-display text-2xl font-bold tracking-tight md:text-3xl">{d.name}</h3>
                <p className="mt-3 text-fg-2">{d.use}</p>
              </a>
            </Reveal>
          ))}
        </div>
        <Reveal className="mt-8 max-w-2xl text-sm text-fg-3">
          Song titles, lyrics, recordings and artwork belong to their respective artists and rights holders. Lyrics are used only to measure
          similarity. For how that works, see{" "}
          <Link href="/how-it-works" className="underline decoration-line underline-offset-4 hover:text-fg">
            How it works
          </Link>
          .
        </Reveal>
      </section>
    </div>
  );
}
