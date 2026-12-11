import { ArrowUpRight } from "lucide-react";
import { listenLinks, useMedia } from "@/lib/media";
import { cn } from "@/lib/utils";

/**
 * "Listen on" links plus a Genius lyrics link. Lyrics themselves are never shown in Resonate.
 * Search URLs, except Apple Music when the song was matched there (`appleMusicUrl`, or looked up
 * from `songId`'s media once something else on the page has fetched it).
 */
export function ListenLinks({
  title,
  artist,
  appleMusicUrl,
  songId,
  compact = false,
  className,
}: {
  title: string;
  artist: string;
  appleMusicUrl?: string | null;
  songId?: number;
  compact?: boolean;
  className?: string;
}) {
  const media = useMedia(songId, false);
  const l = listenLinks(title, artist, appleMusicUrl ?? media?.apple_music_url);
  const services = [
    { href: l.spotify, label: "Spotify", direct: false },
    { href: l.youtubeMusic, label: "YouTube Music", direct: false },
    { href: l.appleMusic, label: "Apple Music", direct: !!(appleMusicUrl ?? media?.apple_music_url) },
  ];
  const chip = cn("chip transition-colors hover:border-violet/60 hover:text-fg", compact && "!px-2.5 !py-1 text-[11px]");
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {!compact && <span className="eyebrow mr-1">Listen on</span>}
        {services.map((s) => (
          <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className={chip} aria-label={`${s.direct ? `Open ${title} in` : `Search for ${title} on`} ${s.label} (opens in a new tab)`}>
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
