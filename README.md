# resonate

**Find songs that feel the same.** A music discovery app that recommends songs by meaning: lyrics (TF-IDF + sentence embeddings) and sound (Spotify audio features), blended into one hybrid score. It has 30-second previews and album art from Apple's iTunes Search API (Deezer as a fallback), wrapped in a motion-driven interface.

```
resonate/
├── backend/                 FastAPI + scikit-learn engine
│   ├── app/
│   │   ├── data.py          dataset loading (Kaggle CSVs, or a synthetic demo catalogue)
│   │   ├── engine.py        TF-IDF, audio scaling, embeddings + HNSW index, KMeans, t-SNE, scoring
│   │   ├── media.py         artwork/previews: iTunes → Deezer chain, matching, SQLite cache, rate limiting
│   │   └── main.py          HTTP endpoints
│   ├── data/                put the Kaggle CSVs here (git-ignored)
│   ├── cache/               joblib artefacts + media.sqlite (auto-created, git-ignored)
│   └── requirements*.txt
└── frontend/                Next.js 14 (App Router) + TypeScript
    └── src/
        ├── app/             routes: / discover mood compare universe how-it-works about (/lab redirects to /compare)
        ├── components/
        │   ├── brand/       animated logo mark
        │   ├── home/        hero wave field, pinned "how it works", feature grid
        │   ├── layout/      nav, footer, custom cursor, grain, Lenis smooth scroll, GSAP route cleanup
        │   ├── player/      PlayButton, MiniPlayer (global), ListenLinks
        │   ├── motion/      Magnetic, TiltCard, Reveal / SplitWords / Parallax
        │   ├── song/        SongSearch, SongCard, SongDetail, CoverArt, RadarChart
        │   └── ui/          Button, ScoreRing, MiniBar, WeightSlider, loaders, states
        └── lib/             typed API client, hooks, activity + player stores, media cache, gsap, utils
```

## Quick start

### 1. Backend (Python 3.10+)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

On first boot the engine fits everything and caches it to `backend/cache/`, logging each step as it goes. Later boots load from the cache without reading the CSVs. The cache is rebuilt only when a CSV's size or modification time changes, or an engine setting below changes.

| Catalogue | Cold build | Warm start | Memory |
|---|---|---|---|
| demo (640 songs) | ~2 s | <1 s | small |
| Million Song only (57k) | under 2 min | 0.5 s | 0.25 GB running |
| 300k Genius + 57k Million Song (≈357k) | ~2 min fitting, plus streaming the 9 GB Genius CSV (~1–2 min) | ~3 s | 1.5 GB peak build, 0.7 GB running |

The 357k row was measured with a synthetic file in the Genius format at full scale. Real Genius lyrics are longer, so expect somewhat more time and memory. With `sentence-transformers` installed, embedding 357k songs on CPU takes hours; the log shows progress and an ETA.

**Real sentence-transformer embeddings (optional):**

```bash
pip install -r requirements-embeddings.txt   # pulls in torch, ~1 GB
```

Without it, the "embedding" model falls back to 24-dimensional LSA (TruncatedSVD over TF-IDF). The Compare page labels which model is active. Delete `backend/cache/` after installing so embeddings are recomputed.

### 2. Frontend (Node 18.17+)

```bash
cd frontend
cp .env.example .env.local        # NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev                       # http://localhost:3000
```

Production build: `npm run build && npm start`.

## Data

The app runs **out of the box** with a deterministic synthetic catalogue (640 invented songs across 8 themes). Titles, artists and word bags are generated, so no real lyrics ship with the repo.

To use the real data, download the Kaggle datasets and place the CSVs in `backend/data/` (any of the lyrics files is enough):

| File | Dataset |
|---|---|
| `song_lyrics.csv` | [Genius Song Lyrics with language information](https://www.kaggle.com/datasets/carlosgdcj/genius-song-lyrics-with-language-information) (`title, tag, artist, year, views, language, lyrics, …`, ~9 GB) |
| `spotify_millsongdata.csv` | [Spotify Million Song Dataset](https://www.kaggle.com/datasets/notshrirang/spotify-million-song-dataset) (`artist, song, link, text`) |
| `dataset.csv` | [Spotify Tracks Dataset](https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset) (`track_name, artists, track_genre, danceability, …`) |

**Genius** is streamed in 100k-row chunks, reading only the columns it needs. The loader keeps `language == "en"`, drops lyrics under 150 characters and the `misc` tag (mostly poems, books and transcripts), deduplicates on normalised title + artist, and keeps the `RESONATE_MAX_SONGS` most-viewed songs. It is then merged with the Million Song lyrics and deduplicated across both; on a duplicate the Genius row wins, since it carries views and a tag. `views` drives search ranking, and the Genius `tag` is the genre wherever Spotify has none.

**Every catalogue song is indexed** (TF-IDF, embeddings, clusters, mood search). Audio features and genre are attached where a track in `dataset.csv` matches, first on artist + title and then on first-listed artist + title. Both sides are normalised: lower-cased, accents and punctuation stripped, and `feat./ft.` parts, bracketed suffixes (`(Remastered 2011)`) and dash suffixes (`- Live`) removed. `dataset.csv` covers only ~90k tracks, so most songs stay lyrics-only: about 3.6% of the Million Song catalogue (2,080 of 57,431) gets audio features. Startup logs the match rate, and `/health` reports `songs_with_audio`, `lyrics_only` and `audio_match_pct`.

Songs without a match have `has_audio: false` and all-zero `audio_features` / `audio_norm`. Their genre is the Genius tag, or `"unknown"` if there is none.

Settings via environment variables:

| Variable | Default | |
|---|---|---|
| `RESONATE_MAX_SONGS` | `300000` | how many Genius songs to keep (most viewed); `0` = all |
| `RESONATE_GENIUS_EXCLUDE_TAGS` | `misc` | comma-separated Genius tags to skip |
| `RESONATE_MAP_POINTS` | `25000` | songs shown on the Universe map (most viewed); clusters still cover all |
| `RESONATE_ITUNES_COUNTRY` | `IN` | iTunes storefront searched first; `US` is tried next when it has no confident match |
| `RESONATE_ITUNES_RPM` | `20` | iTunes requests per minute (Apple allows roughly 20 per IP) |
| `RESONATE_ITUNES_BURST` | `3` | requests allowed back to back before the per-minute spacing applies |
| `RESONATE_PREFETCH` | `0` | `1` starts a background job that slowly fills the media cache (see below) |
| `RESONATE_PREFETCH_INTERVAL` | `9` | seconds between prefetched songs, at least |
| `RESONATE_DEEZER_RPS` | `8` | max Deezer API requests per second (Deezer allows ~10) |
| `RESONATE_TSNE_MAX` | `12000` | t-SNE runs on a sample this size; the remaining songs are placed beside their nearest sampled neighbours |
| `RESONATE_CLUSTERS` | `8` | KMeans k |
| `RESONATE_EMBEDDINGS` | `1` | `0` forces the LSA fallback |
| `RESONATE_CORS_ORIGINS` | `*` | comma-separated list for production |
| `RESONATE_DATA_DIR` / `RESONATE_CACHE_DIR` | `backend/data`, `backend/cache` | |

> **Lyrics are never returned by the API or shown in the UI**: only extracted keywords, scores and metadata.

## API

| Method | Path | Returns |
|---|---|---|
| GET | `/health` | song count, audio-match counts, vocabulary size, data source, embedding method |
| GET | `/search?q=` | autocomplete on title/artist (empty `q` → featured picks) |
| GET | `/songs/{id}` | one song |
| GET | `/recommend?song_id=&w_lyrics=0.6&n=10` | `seed`, `results[]` with `lyric_score`, `audio_score`, `hybrid_score`, `shared_keywords`, `audio_features` |
| POST | `/mood` `{ "query": "sad rainy night songs" }` | `query_terms` (expanded), `results[]` with `matched_keywords` |
| GET | `/compare?song_id=` | `tfidf_results`, `embedding_results`, `overlap`, `metrics` |
| GET | `/clusters` | `points[{id,x,y,cluster,title,artist}]` (most-viewed songs), `clusters[{id,label,terms,size}]` |
| GET | `/track/{id}/media?preview=true&refresh=false` | `{preview_url, cover_small, cover_medium, cover_xl, deezer_url, apple_music_url, source, retry_after}`; `source` is `"itunes"`, `"deezer"` or null (no confident match: every media field null). `retry_after` (seconds) is set when the lookup was rate-limited or a provider was unreachable: nothing was decided, so ask again. `preview=false` (covers) never queues long and skips refreshing Deezer's expiring preview URLs; `refresh=true` re-matches a song whose preview failed to load |

Every song also carries `views` (Genius page views, 0 if unknown). Search ranks matches by quality (exact title, title prefix, artist), then by views; every word of a multi-word query must match the title or artist (`adele hello`).

Interactive docs: http://localhost:8000/docs

### How scores are computed

- **Lyrics:** cleaned text → `TfidfVectorizer(stop_words=english + lyric fillers, max_features=5000, sublinear_tf=True)`; rows are L2-normalised, so `X @ X[seed].T` is the cosine.
- **Audio:** 8 Spotify features → `MinMaxScaler` → **mean-centred** → cosine, clipped to [0, 1]. Without centring, all-positive vectors give cosines that bunch up near 1 and can't tell songs apart.
- **Hybrid:** `w × lyric_cosine + (1 − w) × audio_cosine` when both songs have audio features; otherwise the lyric cosine alone, and the result has `has_audio: false` (shown as "Lyrics only", with no radar). The UI re-ranks instantly on the client with the same formula, then refetches the true top 10 for the new weight.
- **Shared keywords:** top terms by `tfidf_seed × tfidf_match`.
- **Mood:** the query is expanded with a small mood lexicon (`sad → tears, lonely, blue…`), then scored as `0.65 × tfidf_cosine + 0.35 × embedding_cosine`.
- **Universe:** LSA(100) → KMeans for cluster labels, t-SNE (on a sample of up to `RESONATE_TSNE_MAX` songs, others placed by nearest neighbours) for 2D coordinates; labels are each centroid's top TF-IDF terms. `/clusters` is served gzipped.
- **Scale:** TF-IDF is a sparse float32 matrix. Embeddings are stored as float16 and searched through a FAISS HNSW index (`faiss-cpu`, falling back to exact search without it). Mood search scores the union of the best TF-IDF and embedding candidates.

### Previews and artwork (iTunes, then Deezer)

`backend/app/media.py` matches each song once through a chain of public, key-less APIs: the iTunes Search API in `RESONATE_ITUNES_COUNTRY` (default `IN`), then the US storefront, then Deezer. Every provider's candidates go through the same artist + title similarity check (plus a penalty for live/remix/acoustic versions that weren't asked for), so a wrong song is never played; a match without a preview keeps looking further down the chain and is kept for covers only if nothing better turns up.

- **Cache:** matches go into `backend/cache/media.sqlite` (table `media_v2`), keyed by normalised artist + title. iTunes preview URLs are stable, so they are stored; Deezer's are signed and expire, so those are fetched fresh when someone presses play. "No confident match" is cached for 24 hours, matches for 30 days.
- **Rate limit:** iTunes allows roughly 20 requests a minute per IP. All iTunes calls share one limiter (a burst of 3, then one every 3 s). A request that would wait too long (4 s for a cover, 15 s after pressing play) isn't sent: the response has `retry_after` and nothing is cached. HTTP 403/429 triggers an exponential cool-down (30 s, 60 s … 10 min). Concurrent lookups of the same song share one upstream request.
- **Frontend:** covers are requested only for cards near the screen, at most 3 at a time (a play click skips the queue), and cards retry by themselves after `retry_after`. The generated cover shows immediately and the real one crossfades in. Previews are AAC (`.m4a`) from iTunes and MP3 from Deezer; tested playing in Chrome, Edge and Firefox. Without a playable preview the button says "Preview unavailable" with the reason (no match, unsupported format, failed to load, busy), and pressing it opens the player bar with links to listen elsewhere.
- **Cold page cost:** a Discover page (seed + 10 results) needs 11–22 iTunes calls the first time, so on a fresh cache its covers fill in over roughly 25–40 s; after that they come from SQLite in milliseconds. Deezer is not available in every country (e.g. India); there it is skipped automatically.
- **Prefetch (optional):** with `RESONATE_PREFETCH=1` the API fills the cache in the background: first the Discover featured picks, then the top results for ~50 common searches, then the Universe map songs. It only sends a lookup while the iTunes limiter is idle, so visitors keep their full burst, and at most one song every `RESONATE_PREFETCH_INTERVAL` seconds (about 7 a minute). Cached songs are skipped, and it backs off when a lookup comes back busy. At that pace the 25k map songs take a couple of days, and a restart picks up where it left off because the cache persists.
- **Coverage check:** `python -m scripts.media_coverage` (from `backend/`) runs a fixed random sample (`--n 500 --seed 42`) through the same chain and cache, with a progress bar and ETA. It reports the share of songs with a cover and with a playable preview (each URL is downloaded to confirm), split by provider, with 95% Wilson confidence intervals. Misses go to `cache/media_coverage_misses.csv` with a reason: `no_result`, `low_similarity` (plus the closest candidate and its scores), `no_preview`, `load_failed` or `error`. `--recheck-misses` asks the providers again for cached misses, for use after a matcher change. Stop the API while it runs: the two processes would otherwise share Apple's limit without coordinating.

## Frontend notes

- **Design tokens** live in `tailwind.config.ts` (charcoal `#0B0D10`, violet `#7C5CFF`, data colours) and fonts load via `next/font`: Syne (display), Manrope (body), JetBrains Mono (numbers).
- **Motion:** Framer Motion for UI and shared-layout transitions (card → detail), GSAP ScrollTrigger for the pinned horizontal "How it works", Lenis for smooth scroll (wired into GSAP's ticker). Hover effects (cursor, magnetic buttons, tilt) only switch on for fine pointers.
- **Reduced motion:** Lenis, parallax, pinning, the canvas animation (one static frame) and tilt are disabled; reveals become fades.
- **Performance:** the hero canvas and the d3 universe are lazy-loaded client-only, pause offscreen, cap DPR and animate only transform and opacity.
- **Cover art:** real album covers (iTunes or Deezer) crossfade in over a generated cover. The generated one stays when there's no match: valence → hue, energy → saturation and ring count, danceability → secondary hue, tempo → noise frequency, acousticness → blur.
- **Playback:** one global `<audio>` element (`lib/player.ts`), so only one preview plays at a time. Play buttons show a 30 s progress ring, the mini-player bar persists across pages, and the logo's equalizer speeds up while audio plays.
- **Accessibility:** skip link, ARIA combobox for search, Radix slider, focus-trapped detail dialog, keyboard zoom and pan on the universe map (`+` `-` `0` and arrow keys), violet focus rings.

## Customise

- About page copy and credits: `frontend/src/app/about/page.tsx`.
- Mood lexicon: `MOOD_LEXICON` in `backend/app/engine.py`.
