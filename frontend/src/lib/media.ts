"use client";

import { useEffect, useState } from "react";
import { api, type Media } from "./api";

/**
 * Client side of /track/{id}/media. The API is rate-limited upstream (iTunes allows ~20
 * lookups a minute), so:
 *  - every component asking about a song shares one request and one result (`cache` + `subs`);
 *  - cover lookups run at most MAX_CONCURRENT at a time, and only for cards on screen
 *    (callers pass `enabled`); a play click skips the queue;
 *  - a result with `retry_after` decided nothing: it is not cached, and mounted cards ask again later.
 */
const MAX_CONCURRENT = 3;
/** Deezer preview URLs are signed and expire; iTunes ones don't. */
const DEEZER_PREVIEW_MAX_AGE_MS = 5 * 60 * 1000;
const OFFLINE: Media = {
  preview_url: null,
  cover_small: null,
  cover_medium: null,
  cover_xl: null,
  deezer_url: null,
  apple_music_url: null,
  source: null,
  retry_after: 30,
};

type Entry = { at: number; withPreview: boolean; promise: Promise<Media>; value?: Media };
const cache = new Map<number, Entry>();
const subs = new Map<number, Set<(m: Media) => void>>();

let active = 0;
const queue: Array<() => void> = [];
function throttled<T>(run: () => Promise<T>): Promise<T> {
  return new Promise<void>((go) => {
    if (active < MAX_CONCURRENT) {
      active++;
      go();
    } else queue.push(() => (active++, go()));
  })
    .then(run)
    .finally(() => {
      active--;
      queue.shift()?.();
    });
}

function load(id: number, { withPreview, refresh = false }: { withPreview: boolean; refresh?: boolean }): Entry {
  const call = () => api.media(id, { preview: withPreview, refresh });
  const entry: Entry = {
    at: Date.now(),
    withPreview,
    promise: (withPreview ? call() : throttled(call)).catch(() => OFFLINE).then((m) => {
      entry.value = m;
      if (m.retry_after != null && cache.get(id) === entry) cache.delete(id); // undecided: allow a later retry
      subs.get(id)?.forEach((fn) => fn(m));
      return m;
    }),
  };
  cache.set(id, entry);
  return entry;
}

/** True if this cached result can be played as is (or is a definite "no preview"). */
function settled(e: Entry, m: Media): boolean {
  if (m.retry_after != null) return false;
  if (m.source !== "deezer") return true; // iTunes URLs are stable; source null = no match
  return e.withPreview && !!m.preview_url && Date.now() - e.at < DEEZER_PREVIEW_MAX_AGE_MS;
}

/** Media with a playable preview URL, for the player. `force` re-matches (the preview failed to load). */
export async function fetchMedia(id: number, { force = false } = {}): Promise<Media> {
  const hit = cache.get(id);
  if (hit && !force) {
    const m = await hit.promise;
    if (settled(hit, m)) return m;
  }
  return load(id, { withPreview: true, refresh: force }).promise;
}

/**
 * Covers and match info for a song. `undefined` until known. With `enabled` false (card off
 * screen) nothing is requested, but a result fetched elsewhere (e.g. by pressing play) still arrives.
 */
export function useMedia(id: number | null | undefined, enabled = true): Media | undefined {
  const [media, setMedia] = useState<Media | undefined>(() => (id != null ? cache.get(id)?.value : undefined));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (id == null) return setMedia(undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const receive = (m: Media) => {
      setMedia(m);
      clearTimeout(timer);
      if (m.retry_after != null) timer = setTimeout(() => setAttempt((a) => a + 1), m.retry_after * 1000);
    };
    const set = subs.get(id) ?? new Set();
    subs.set(id, set);
    set.add(receive);

    const known = cache.get(id);
    if (known?.value) receive(known.value);
    else {
      setMedia(undefined);
      if (!known && enabled) load(id, { withPreview: false });
    }
    return () => {
      clearTimeout(timer);
      set.delete(receive);
      if (!set.size) subs.delete(id);
    };
  }, [id, enabled, attempt]);

  return media;
}

/** Outbound "listen on" / lyrics links. Search URLs (no accounts or keys), or the matched Apple Music page. */
export function listenLinks(title: string, artist: string, appleMusicUrl?: string | null) {
  const q = encodeURIComponent(`${title} ${artist}`);
  return {
    spotify: `https://open.spotify.com/search/${q}`,
    youtubeMusic: `https://music.youtube.com/search?q=${q}`,
    appleMusic: appleMusicUrl || `https://music.apple.com/us/search?term=${q}`,
    genius: `https://genius.com/search?q=${q}`,
  };
}

/** Can this browser decode the preview's format? (iTunes: AAC in MP4; Deezer: MP3.) */
export function canPlayPreview(media: Pick<Media, "source" | "preview_url">): boolean {
  if (typeof document === "undefined" || !media.preview_url) return !!media.preview_url;
  const a = document.createElement("audio");
  const aac = /\.m4a(\?|$)/i.test(media.preview_url) || media.source === "itunes";
  return aac ? a.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== "" : a.canPlayType("audio/mpeg") !== "";
}
