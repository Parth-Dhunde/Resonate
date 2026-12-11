# resonate

**Find songs that feel the same.** An NLP-powered song similarity and discovery engine: lyrics (TF-IDF + sentence embeddings) and sound (Spotify audio features), blended into one hybrid score, wrapped in a motion-driven interface.

```
resonate/
├── backend/                 FastAPI + scikit-learn engine
│   ├── app/
│   │   ├── data.py          dataset loading (Kaggle CSVs, or a synthetic demo catalogue)
│   │   ├── engine.py        TF-IDF, audio scaling, embeddings, KMeans, t-SNE, scoring
│   │   └── main.py          HTTP endpoints
│   ├── data/                put the Kaggle CSVs here (git-ignored)
│   ├── cache/               joblib artefacts (auto-created, git-ignored)
│   └── requirements*.txt
└── frontend/                Next.js 14 (App Router) + TypeScript
    └── src/
        ├── app/             routes: / discover mood lab universe how-it-works about
        ├── components/
        │   ├── brand/       animated logo mark
        │   ├── home/        hero wave field, pinned "how it works", feature grid
        │   ├── layout/      nav, footer, custom cursor, grain, Lenis smooth scroll
        │   ├── motion/      Magnetic, TiltCard, Reveal / SplitWords / Parallax
        │   ├── song/        SongSearch, SongCard, SongDetail, CoverArt, RadarChart
        │   └── ui/          Button, ScoreRing, MiniBar, WeightSlider, loaders, states
        └── lib/             typed API client, hooks, activity store, utils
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

On first boot the engine fits everything and caches it to `backend/cache/` (about 2 s for the demo set; a few minutes for 4,000 real songs because of t-SNE). Later boots load from the cache.

**Real sentence-transformer embeddings (optional):**

```bash
pip install -r requirements-embeddings.txt   # pulls in torch, ~1 GB
```

Without it, the "embedding" model falls back to 24-dimensional LSA (TruncatedSVD over TF-IDF). The Lab page labels which model is active. Delete `backend/cache/` after installing so embeddings are recomputed.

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

To use the real data, download both Kaggle datasets and place the CSVs in `backend/data/`:

| File | Dataset |
|---|---|
| `spotify_millsongdata.csv` | [Spotify Million Song Dataset](https://www.kaggle.com/datasets/notshrirang/spotify-million-song-dataset) (`artist, song, link, text`) |
| `dataset.csv` | [Spotify Tracks Dataset](https://www.kaggle.com/datasets/maharshipandya/-spotify-tracks-dataset) (`track_name, artists, track_genre, danceability, …`) |

The two are joined on a normalised `artist|title` key. Settings via environment variables:

| Variable | Default | |
|---|---|---|
| `RESONATE_MAX_SONGS` | `4000` | cap on joined songs (t-SNE cost grows fast) |
| `RESONATE_CLUSTERS` | `8` | KMeans k |
| `RESONATE_EMBEDDINGS` | `1` | `0` forces the LSA fallback |
| `RESONATE_CORS_ORIGINS` | `*` | comma-separated list for production |
| `RESONATE_DATA_DIR` / `RESONATE_CACHE_DIR` | `backend/data`, `backend/cache` | |

> **Lyrics are never returned by the API or shown in the UI**: only extracted keywords, scores and metadata.

## API

| Method | Path | Returns |
|---|---|---|
| GET | `/health` | song count, vocabulary size, data source, embedding method |
| GET | `/search?q=` | autocomplete on title/artist (empty `q` → featured picks) |
| GET | `/songs/{id}` | one song |
| GET | `/recommend?song_id=&w_lyrics=0.6&n=10` | `seed`, `results[]` with `lyric_score`, `audio_score`, `hybrid_score`, `shared_keywords`, `audio_features` |
| POST | `/mood` `{ "query": "sad rainy night songs" }` | `query_terms` (expanded), `results[]` with `matched_keywords` |
| GET | `/compare?song_id=` | `tfidf_results`, `embedding_results`, `overlap`, `metrics` |
| GET | `/clusters` | `points[{id,x,y,cluster,title,artist}]`, `clusters[{id,label,terms,size}]` |

Interactive docs: http://localhost:8000/docs

### How scores are computed

- **Lyrics:** cleaned text → `TfidfVectorizer(stop_words=english + lyric fillers, max_features=5000, sublinear_tf=True)`; rows are L2-normalised, so `X @ X[seed].T` is the cosine.
- **Audio:** 8 Spotify features → `MinMaxScaler` → **mean-centred** → cosine, clipped to [0, 1]. Without centring, all-positive vectors give cosines that bunch up near 1 and can't tell songs apart.
- **Hybrid:** `w × lyric_cosine + (1 − w) × audio_cosine`. The UI re-ranks instantly on the client with the same formula, then refetches the true top 10 for the new weight.
- **Shared keywords:** top terms by `tfidf_seed × tfidf_match`.
- **Mood:** the query is expanded with a small mood lexicon (`sad → tears, lonely, blue…`), then scored as `0.65 × tfidf_cosine + 0.35 × embedding_cosine`.
- **Universe:** LSA(100) → KMeans for cluster labels, t-SNE for 2D coordinates; labels are each centroid's top TF-IDF terms.

## Frontend notes

- **Design tokens** live in `tailwind.config.ts` (charcoal `#0B0D10`, violet `#7C5CFF`, data colours) and fonts load via `next/font`: Syne (display), Manrope (body), JetBrains Mono (numbers).
- **Motion:** Framer Motion for UI and shared-layout transitions (card → detail), GSAP ScrollTrigger for the pinned horizontal "How it works", Lenis for smooth scroll (wired into GSAP's ticker). Hover effects (cursor, magnetic buttons, tilt) only switch on for fine pointers.
- **Reduced motion:** Lenis, parallax, pinning, the canvas animation (one static frame) and tilt are disabled; reveals become fades.
- **Performance:** the hero canvas and the d3 universe are lazy-loaded client-only, pause offscreen, cap DPR and animate only transform and opacity.
- **Cover art** is generated per song: valence → hue, energy → saturation and ring count, danceability → secondary hue, tempo → noise frequency, acousticness → blur.
- **Accessibility:** skip link, ARIA combobox for search, Radix slider, focus-trapped detail dialog, keyboard zoom and pan on the universe map (`+` `-` `0` and arrow keys), violet focus rings.

## Customise

- Team members: `frontend/src/app/about/page.tsx` (`TEAM`, currently placeholders).
- Mood lexicon: `MOOD_LEXICON` in `backend/app/engine.py`.
