# resonate

**Find songs that feel the same.** A music discovery app that recommends songs by meaning: lyrics (TF-IDF + sentence embeddings) and sound (Spotify audio features), blended into one hybrid score. It has 30-second previews and album art from Deezer, wrapped in a motion-driven interface.

```
resonate/
├── backend/                 FastAPI + scikit-learn engine
│   ├── app/
│   │   ├── data.py          dataset loading (Kaggle CSVs, or a synthetic demo catalogue)
│   │   ├── engine.py        TF-IDF, audio scaling, embeddings + HNSW index, KMeans, t-SNE, scoring
│   │   ├── media.py         Deezer artwork/previews: matching, SQLite cache, throttling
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
| GET | `/track/{id}/media?preview=true` | Deezer `{preview_url, cover_small, cover_medium, cover_xl, deezer_url}`; all null if no confident match. `preview=false` returns covers only, without refreshing the expiring preview URL |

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

### Previews and artwork (Deezer)

`backend/app/media.py` matches each song once through Deezer's public search API: no key needed, artist and title similarity validated. It stores the match (track id, covers, link) in `backend/cache/media.sqlite`. Preview URLs are signed and expire, so they are never stored on disk; they are fetched fresh when someone presses play. Requests are throttled, and failures, quota errors or a country Deezer doesn't serve degrade to null fields without caching a negative. **Deezer is not available everywhere** (e.g. India): from such a country every lookup returns nulls and the UI keeps its generated covers with play disabled, so deploy the API in a supported region.

## Frontend notes

- **Design tokens** live in `tailwind.config.ts` (charcoal `#0B0D10`, violet `#7C5CFF`, data colours) and fonts load via `next/font`: Syne (display), Manrope (body), JetBrains Mono (numbers).
- **Motion:** Framer Motion for UI and shared-layout transitions (card → detail), GSAP ScrollTrigger for the pinned horizontal "How it works", Lenis for smooth scroll (wired into GSAP's ticker). Hover effects (cursor, magnetic buttons, tilt) only switch on for fine pointers.
- **Reduced motion:** Lenis, parallax, pinning, the canvas animation (one static frame) and tilt are disabled; reveals become fades.
- **Performance:** the hero canvas and the d3 universe are lazy-loaded client-only, pause offscreen, cap DPR and animate only transform and opacity.
- **Cover art:** real album covers from Deezer fade in over a generated cover. The generated one stays when there's no match: valence → hue, energy → saturation and ring count, danceability → secondary hue, tempo → noise frequency, acousticness → blur.
- **Playback:** one global `<audio>` element (`lib/player.ts`), so only one preview plays at a time. Play buttons show a 30 s progress ring, the mini-player bar persists across pages, and the logo's equalizer speeds up while audio plays.
- **Accessibility:** skip link, ARIA combobox for search, Radix slider, focus-trapped detail dialog, keyboard zoom and pan on the universe map (`+` `-` `0` and arrow keys), violet focus rings.

## Customise

- About page copy and credits: `frontend/src/app/about/page.tsx`.
- Mood lexicon: `MOOD_LEXICON` in `backend/app/engine.py`.
