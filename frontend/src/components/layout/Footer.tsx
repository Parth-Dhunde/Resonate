import Link from "next/link";
import { LogoMark } from "@/components/brand/Logo";
import { NAV_LINKS } from "@/lib/nav";

const CREDITS = [
  { label: "Genius Song Lyrics", href: "https://www.kaggle.com/datasets/carlosgdcj/genius-song-lyrics-with-language-information" },
  { label: "Spotify Million Song Dataset", href: "https://www.kaggle.com/datasets/notshrirang/spotify-million-song-dataset" },
  { label: "Spotify Tracks Dataset", href: "https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset" },
  { label: "iTunes Search API", href: "https://performance-partners.apple.com/search-api" },
  { label: "Deezer API", href: "https://developers.deezer.com/api" },
];

export function Footer() {
  return (
    <footer className="relative mt-32 overflow-hidden border-t border-line">
      <div className="container-x grid gap-12 py-16 md:grid-cols-12">
        <div className="md:col-span-5">
          <p className="font-display text-[clamp(2.75rem,7vw,5.5rem)] font-bold leading-[0.9] tracking-[-0.05em]">
            find songs that <span className="text-sweep">feel</span> the same.
          </p>
          <Link
            href="/discover"
            className="mt-8 inline-flex h-11 items-center rounded-full bg-violet px-5 text-sm font-semibold text-white transition-colors hover:bg-violet-hover"
          >
            Start with a song
          </Link>
        </div>
        <nav aria-label="Footer" className="md:col-span-2 md:col-start-7">
          <p className="eyebrow mb-4">Explore</p>
          <ul className="space-y-2">
            <li>
              <Link href="/" className="text-fg-2 transition-colors hover:text-fg">
                Home
              </Link>
            </li>
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="text-fg-2 transition-colors hover:text-fg">
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/about#privacy" className="text-fg-2 transition-colors hover:text-fg">
                Privacy
              </Link>
            </li>
          </ul>
        </nav>
        <div className="md:col-span-4">
          <p className="eyebrow mb-4">Credits</p>
          <ul className="space-y-2">
            {CREDITS.map((c) => (
              <li key={c.href}>
                <a href={c.href} target="_blank" rel="noopener noreferrer" className="text-fg-2 transition-colors hover:text-fg">
                  {c.label} ↗
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs leading-relaxed text-fg-3">
            Songs, lyrics, recordings and artwork belong to their artists and rights holders. Artwork and previews via Apple Music and Deezer.
          </p>
        </div>
      </div>
      <div className="container-x flex flex-col gap-3 border-t border-line py-6 text-xs text-fg-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="inline-flex items-center gap-2">
          <LogoMark className="h-5 w-5 shrink-0" animate={false} /> Resonate © 2026 · Built by Parth Dhunde
        </span>
        <span className="font-mono">Lyrics are never shown: only keywords, scores &amp; metadata.</span>
      </div>
    </footer>
  );
}
