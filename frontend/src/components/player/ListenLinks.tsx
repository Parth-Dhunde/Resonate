import { ArrowUpRight } from "lucide-react";
import { listenLinks } from "@/lib/media";
import { cn } from "@/lib/utils";

/** "Listen on" search links plus a Genius lyrics link. Lyrics themselves are never shown in Resonate. */
export function ListenLinks({ title, artist, compact = false, className }: { title: string; artist: string; compact?: boolean; className?: string }) {
  const l = listenLinks(title, artist);
  const services = [
    { href: l.spotify, label: "Spotify" },
    { href: l.youtubeMusic, label: "YouTube Music" },
    { href: l.appleMusic, label: "Apple Music" },
  ];
  const chip = cn("chip transition-colors hover:border-violet/60 hover:text-fg", compact && "!px-2.5 !py-1 text-[11px]");
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {!compact && <span className="eyebrow mr-1">Listen on</span>}
        {services.map((s) => (
          <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className={chip} aria-label={`Search for ${title} on ${s.label} (opens in a new tab)`}>
            {s.label}
            <ArrowUpRight size={12} aria-hidden />
          </a>
        ))}
        {compact && (
          <a href={l.genius} target="_blank" rel="noopener noreferrer" className={chip} aria-label={`Read the lyrics of ${title} on Genius (opens in a new tab)`}>
            Lyrics on Genius
            <ArrowUpRight size={12} aria-hidden />
          </a>
        )}
      </div>
      {!compact && (
        <a
          href={l.genius}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-2 text-sm text-fg-2 underline decoration-line underline-offset-4 transition-colors hover:text-fg hover:decoration-violet"
        >
          Read lyrics on Genius <ArrowUpRight size={14} aria-hidden />
        </a>
      )}
    </div>
  );
}
