import { activity } from "./activity";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

export type RadarKey = "danceability" | "energy" | "valence" | "acousticness" | "tempo";
export type AudioFeatures = Record<RadarKey, number>;

export interface Song {
  id: number;
  title: string;
  artist: string;
  genre: string;
  cluster: number;
  keywords: string[];
  audio_features: AudioFeatures;
  /** Min-max scaled 0..1 versions of audio_features (used for radar + cover art). */
  audio_norm: AudioFeatures;
}

export interface SharedKeyword {
  term: string;
  weight: number;
}

export interface Recommendation extends Song {
  lyric_score: number;
  audio_score: number;
  hybrid_score: number;
  shared_keywords: SharedKeyword[];
}

export interface RecommendResponse {
  seed: Song;
  weights: { lyrics: number; audio: number };
  results: Recommendation[];
}

export interface MoodResult extends Song {
  score: number;
  tfidf_score: number;
  embedding_score: number;
  matched_keywords: string[];
}

export interface MoodResponse {
  query: string;
  query_terms: string[];
  embedding_method: string;
  results: MoodResult[];
}

export interface ScoredSong extends Song {
  score: number;
}

export interface MethodMetrics {
  genre_match_pct: number;
  avg_score: number;
  response_ms: number;
}

export interface CompareResponse {
  seed: Song;
  tfidf_results: ScoredSong[];
  embedding_results: ScoredSong[];
  overlap: number[];
  metrics: { tfidf: MethodMetrics; embedding: MethodMetrics; overlap_pct: number };
  embedding_method: string;
}

export interface ClusterPoint {
  id: number;
  x: number;
  y: number;
  cluster: number;
  title: string;
  artist: string;
  genre: string;
}

export interface ClusterInfo {
  id: number;
  label: string;
  terms: string[];
  size: number;
}

export interface ClustersResponse {
  points: ClusterPoint[];
  clusters: ClusterInfo[];
}

export interface Health {
  status: string;
  songs: number;
  vocabulary: number;
  clusters: number;
  source: "kaggle" | "demo";
  embedding_method: string;
}

export class ApiError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit & { track?: boolean }): Promise<T> {
  const track = init?.track ?? true;
  if (track) activity.start();
  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        detail = (await res.json()).detail ?? detail;
      } catch {}
      throw new ApiError(typeof detail === "string" ? detail : "Request failed", res.status);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError("Can't reach the Resonate engine. Is the API running on " + API_URL + "?");
  } finally {
    if (track) activity.end();
  }
}

export const api = {
  health: () => request<Health>("/health", { track: false }),
  search: (q: string, signal?: AbortSignal) =>
    request<{ results: Song[] }>(`/search?q=${encodeURIComponent(q)}&limit=8`, { signal, track: false }).then(
      (r) => r.results,
    ),
  song: (id: number) => request<Song>(`/songs/${id}`),
  recommend: (songId: number, wLyrics = 0.6, n = 10, signal?: AbortSignal) =>
    request<RecommendResponse>(`/recommend?song_id=${songId}&w_lyrics=${wLyrics.toFixed(2)}&n=${n}`, { signal }),
  mood: (query: string, n = 12) => request<MoodResponse>("/mood", { method: "POST", body: JSON.stringify({ query, n }) }),
  compare: (songId: number) => request<CompareResponse>(`/compare?song_id=${songId}`),
  clusters: () => request<ClustersResponse>("/clusters"),
};
