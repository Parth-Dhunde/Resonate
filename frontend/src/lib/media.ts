"use client";

import { useEffect, useState } from "react";
import { api, type Media } from "./api";

/** Preview URLs are signed and expire; refetch after this long. Covers never change. */
const PREVIEW_MAX_AGE_MS = 5 * 60 * 1000;

type Entry = { at: number; promise: Promise<Media | null>; value?: Media | null };
const playable = new Map<number, Entry>(); // includes a fresh preview URL
const covers = new Map<number, Entry>(); // covers / match only, kept for the session

function load(map: Map<number, Entry>, id: number, preview: boolean): Entry {
  const entry: Entry = {
    at: Date.now(),
    promise: api.media(id, preview).then(
      (m) => (entry.value = m),
      () => {
        if (map.get(id) === entry) map.delete(id); // transient failure: allow a retry later
        return (entry.value = null);
      },
    ),
  };
  map.set(id, entry);
  return entry;
}

/** Media with a playable preview URL. Reuses one fetched in the last few minutes unless `force`. */
export function fetchMedia(id: number, { force = false } = {}): Promise<Media | null> {
  const hit = playable.get(id);
  if (hit && !force && Date.now() - hit.at < PREVIEW_MAX_AGE_MS) return hit.promise;
  return load(playable, id, true).promise;
}

/** Covers and match info (the preview URL may be null). Undefined while loading, null on failure. */
export function useMedia(id: number | null | undefined): Media | null | undefined {
  const [media, setMedia] = useState<Media | null | undefined>(() => (id != null ? covers.get(id)?.value : undefined));
  useEffect(() => {
    if (id == null) return setMedia(undefined);
    let live = true;
    const entry = covers.get(id) ?? load(covers, id, false);
    setMedia(entry.value);
    entry.promise.then((m) => live && setMedia(m));
    return () => {
      live = false;
    };
  }, [id]);
  return media;
}

/** Outbound "listen on" / lyrics links. Search URLs: no accounts or API keys needed. */
export function listenLinks(title: string, artist: string) {
  const q = encodeURIComponent(`${title} ${artist}`);
  return {
    spotify: `https://open.spotify.com/search/${q}`,
    youtubeMusic: `https://music.youtube.com/search?q=${q}`,
    appleMusic: `https://music.apple.com/us/search?term=${q}`,
    genius: `https://genius.com/search?q=${q}`,
  };
}
