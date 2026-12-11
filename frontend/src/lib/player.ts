"use client";

import { useSyncExternalStore } from "react";
import { canPlayPreview, fetchMedia } from "./media";

/**
 * One global audio player: a single <audio> element, so starting a track stops any other.
 * Two subscription channels: `state` (track/status, changes rarely) and `progress` (per frame
 * while playing), so only progress rings / bars re-render at 60fps.
 */
export type PlayerTrack = {
  id: number;
  title: string;
  artist: string;
  cover: string | null;
  /** Where the preview comes from, for attribution: the matched track's page. */
  sourceUrl?: string | null;
  source?: "itunes" | "deezer" | null;
};
export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "unavailable";
/** Why there is no preview: no confident match, a codec this browser lacks, a failed load, or the lookup is rate-limited. */
export type UnavailableReason = "none" | "unsupported" | "error" | "busy";
type State = { track: PlayerTrack | null; status: PlayerStatus; reason: UnavailableReason | null };

export const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  none: "No 30-second preview found for this song",
  unsupported: "This browser can't play the preview's audio format (AAC)",
  error: "The preview failed to load",
  busy: "Previews are busy right now. Try again in a moment",
};

let state: State = { track: null, status: "idle", reason: null };
let progress = 0; // 0..1 of the 30 s preview
let audio: HTMLAudioElement | null = null;
let raf = 0;
let token = 0; // guards against a slow fetch for an earlier click finishing after a newer one
let retried = false;

const stateSubs = new Set<() => void>();
const progressSubs = new Set<() => void>();
const emit = (subs: Set<() => void>) => subs.forEach((l) => l());

function setState(next: Partial<State>) {
  state = { ...state, reason: null, ...next };
  emit(stateSubs);
}

function setProgress(p: number) {
  progress = p;
  emit(progressSubs);
}

function tick() {
  if (audio && audio.duration > 0) setProgress(audio.currentTime / audio.duration);
  raf = requestAnimationFrame(tick);
}

function stopTicking() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function el(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.addEventListener("playing", () => {
    retried = false;
    setState({ status: "playing" });
    if (!raf) raf = requestAnimationFrame(tick);
  });
  audio.addEventListener("pause", () => {
    stopTicking();
    if (state.status === "playing") setState({ status: "paused" });
  });
  audio.addEventListener("ended", () => {
    stopTicking();
    setProgress(0);
    setState({ status: "paused" });
  });
  audio.addEventListener("error", () => {
    stopTicking();
    if (!audio?.getAttribute("src")) return; // close() clears the source, which fires an error: not a failure
    // Most likely an expired or moved preview URL: re-match once, then give up.
    if (state.track && !retried) {
      retried = true;
      void start(state.track, true);
    } else setState({ status: "unavailable", reason: "error" });
  });
  return audio;
}

async function start(track: PlayerTrack, force = false) {
  const my = ++token;
  if (!force) retried = false;
  const a = el();
  a.pause();
  setProgress(0);
  setState({ track, status: "loading" });
  const media = await fetchMedia(track.id, { force });
  if (my !== token) return; // a newer click won
  const withMedia = {
    ...track,
    cover: media.cover_medium ?? track.cover,
    source: media.source,
    sourceUrl: media.apple_music_url ?? media.deezer_url,
  };
  if (!media.preview_url) return setState({ track: withMedia, status: "unavailable", reason: media.retry_after != null ? "busy" : "none" });
  if (!canPlayPreview(media)) return setState({ track: withMedia, status: "unavailable", reason: "unsupported" });
  setState({ track: withMedia });
  a.src = media.preview_url;
  setMediaSession(track, media.cover_xl);
  try {
    await a.play();
  } catch (e) {
    if (my === token && (e as Error).name !== "AbortError") setState({ status: "paused" }); // e.g. autoplay blocked
  }
}

function setMediaSession(track: PlayerTrack, artwork: string | null) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    artwork: artwork ? [{ src: artwork, sizes: "1000x1000" }] : [],
  });
  navigator.mediaSession.setActionHandler("play", () => player.resume());
  navigator.mediaSession.setActionHandler("pause", () => player.pause());
}

export const player = {
  /** Play this song, or pause/resume it if it is already the current track. */
  toggle(track: PlayerTrack) {
    if (state.track?.id === track.id && state.status !== "unavailable") {
      if (state.status === "playing" || state.status === "loading") return player.pause();
      return player.resume();
    }
    void start(track);
  },
  /** Open the bar for a song that has no playable preview, explaining why (with other ways to listen). */
  showUnavailable(track: PlayerTrack, reason: UnavailableReason) {
    token++;
    stopTicking();
    audio?.pause();
    setProgress(0);
    setState({ track, status: "unavailable", reason });
  },
  pause() {
    token++; // cancels a pending start
    audio?.pause();
    if (state.status === "loading") setState({ status: "paused" });
  },
  resume() {
    if (!state.track) return;
    if (!audio?.src) return void start(state.track);
    audio.play().catch(() => setState({ status: "paused" }));
  },
  seek(fraction: number) {
    if (audio && audio.duration > 0) {
      audio.currentTime = Math.max(0, Math.min(1, fraction)) * audio.duration;
      setProgress(audio.currentTime / audio.duration);
    }
  },
  close() {
    token++;
    stopTicking();
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setProgress(0);
    setState({ track: null, status: "idle" });
  },
};

const subscribe = (subs: Set<() => void>) => (l: () => void) => {
  subs.add(l);
  return () => {
    subs.delete(l);
  };
};
const subscribeState = subscribe(stateSubs);
const subscribeProgress = subscribe(progressSubs);
const IDLE: State = { track: null, status: "idle", reason: null };

export function usePlayer(): State {
  return useSyncExternalStore(subscribeState, () => state, () => IDLE);
}

/** Progress (0..1) of `id` if it is the current track, else 0. */
export function usePlayerProgress(id?: number): number {
  return useSyncExternalStore(
    subscribeProgress,
    () => (id == null || state.track?.id === id ? progress : 0),
    () => 0,
  );
}

/** True while audio is actually playing (drives the logo's equalizer). */
export function useIsPlaying(): boolean {
  return useSyncExternalStore(subscribeState, () => state.status === "playing", () => false);
}
