"""Dataset loading.

Real mode
---------
Put any of these Kaggle CSVs into ``backend/data``:

* ``song_lyrics.csv``           Genius Song Lyrics (carlosgdcj/genius-song-lyrics-with-language-information):
                                title, tag, artist, year, views, language, lyrics. Very large: streamed in chunks.
* ``spotify_millsongdata.csv``  Spotify Million Song Dataset: artist, song, link, text
* ``dataset.csv``               Spotify Tracks Dataset: track_name, artists, track_genre, audio features...

The catalogue is every lyrics song from both lyrics files, deduplicated on a
normalised artist + title key. From Genius only English songs with real lyrics
are kept, and only the ``RESONATE_MAX_SONGS`` most-viewed ones.

Audio features (and the Spotify genre) are attached where a track matches, in two
tiers on normalised keys: full artist + title, then first-listed artist + title.
Normalisation lower-cases, strips accents and punctuation, and drops "feat./ft."
parts and suffixes such as "(Remastered 2011)" or "- Live". Songs without a match
carry ``has_audio = False`` and NaN audio columns; their genre is the Genius tag.

Lyrics are only used to fit the NLP models and are never returned by the API.

Demo mode
---------
If no lyrics CSV is present, a deterministic synthetic catalogue is generated so the
whole app runs out of the box. Titles, artists and "lyrics" are invented word
bags built from themed vocabularies (no real lyrics are bundled).
"""
from __future__ import annotations

import logging
import os
import random
import re
import time
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd

log = logging.getLogger("resonate")

DATA_DIR = Path(os.getenv("RESONATE_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
GENIUS_CSV = DATA_DIR / "song_lyrics.csv"
LYRICS_CSV = DATA_DIR / "spotify_millsongdata.csv"
TRACKS_CSV = DATA_DIR / "dataset.csv"
# Cap on Genius songs, keeping the most-viewed ones. 0 means no cap.
MAX_SONGS = int(os.getenv("RESONATE_MAX_SONGS", "300000"))
# Genius tags to skip. "misc" is mostly non-music text (poems, books, transcripts).
EXCLUDE_TAGS = {t.strip() for t in os.getenv("RESONATE_GENIUS_EXCLUDE_TAGS", "misc").split(",") if t.strip()}
MIN_LYRICS_CHARS = 150
MAX_LYRICS_CHARS = 4000  # enough text for TF-IDF/embeddings; bounds memory on the 9 GB Genius file
CHUNK_ROWS = 100_000
# Bump when the catalogue / matching rules change so cached artifacts are rebuilt.
MATCH_VERSION = "match-v3"

AUDIO_COLS = [
    "danceability",
    "energy",
    "valence",
    "acousticness",
    "tempo",
    "speechiness",
    "instrumentalness",
    "liveness",
]
UNKNOWN_GENRE = "unknown"

_BRACKETS = re.compile(r"\([^)]*\)|\[[^\]]*\]|\{[^}]*\}")
_DASH_SUFFIX = re.compile(r"\s+[-\u2013\u2014]\s+.*$")  # "Song - Live", "Song - Remastered 2011"
_FEAT = re.compile(r"\s(?:feat|ft|featuring)\b\.?.*$")
_ARTIST_SPLIT = re.compile(r"\s*(?:;|,|/|\s&\s|\sand\s|\sx\s|\swith\s)\s*")
_NON_WORD = re.compile(r"[\W_]+")


def _base(s: object) -> str:
    """Lower-case, accent-free, bracket-free, feat-free text (spaces kept)."""
    s = unicodedata.normalize("NFKD", str(s))
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = _BRACKETS.sub(" ", s)
    return " " + re.sub(r"\s+", " ", s).strip() + " "


def _squash(s: str) -> str:
    return _NON_WORD.sub("", s.replace("&", " and "))


def norm_title(s: object) -> str:
    b = _base(s)
    b = _FEAT.sub(" ", b)
    b = _DASH_SUFFIX.sub(" ", b)
    b = re.sub(r"in['’](?=\s)", "ing", b)  # "Comin'" == "Coming"
    b = re.sub(r"^\s*the\s+", "", b)
    out = _squash(b)
    return out or _squash(str(s).lower())  # e.g. a title that is only "(Untitled)"


def norm_artist(s: object) -> str:
    b = _FEAT.sub(" ", _base(s)).strip()
    b = re.sub(r"^the\s+", "", b)
    return _squash(b)


def first_artist(s: object) -> str:
    b = _FEAT.sub(" ", _base(s)).strip()
    b = _ARTIST_SPLIT.split(b, maxsplit=1)[0]
    return _squash(re.sub(r"^the\s+", "", b))


def fingerprint() -> str:
    """Identifies the source data cheaply (size + mtime) so the cache can skip CSV parsing."""
    if not (GENIUS_CSV.exists() or LYRICS_CSV.exists()):
        return "demo"
    parts = []
    for p in (GENIUS_CSV, LYRICS_CSV, TRACKS_CSV):
        if p.exists():
            st = p.stat()
            parts.append(f"{p.resolve()}:{st.st_size}:{st.st_mtime_ns}")
        else:
            parts.append(f"{p.name}:missing")
    tags = ",".join(sorted(EXCLUDE_TAGS))
    return "|".join(parts) + f"|{MATCH_VERSION}|max={MAX_SONGS}|skip={tags}|min={MIN_LYRICS_CHARS}"


def _key(artist: pd.Series, title: pd.Series) -> pd.Series:
    return artist.map(norm_artist) + "|" + title.map(norm_title)


def load_genius() -> pd.DataFrame | None:
    """Stream song_lyrics.csv; keep English songs with real lyrics, most-viewed first, deduplicated."""
    if not GENIUS_CSV.exists():
        return None
    cols = ["title", "tag", "artist", "views", "language", "lyrics"]
    # Keep a little headroom over MAX_SONGS so dedupe (done once, at the end) still leaves MAX_SONGS songs.
    pool_size = int(MAX_SONGS * 1.3) if MAX_SONGS > 0 else 0
    pool: pd.DataFrame | None = None
    seen = kept = 0
    t0 = time.perf_counter()
    size_mb = GENIUS_CSV.stat().st_size / 1e6
    log.info("Streaming %s (%.0f MB) in chunks of %s rows", GENIUS_CSV.name, size_mb, f"{CHUNK_ROWS:,}")
    reader = pd.read_csv(GENIUS_CSV, usecols=cols, chunksize=CHUNK_ROWS, dtype={"title": str, "artist": str, "tag": str,
                                                                                  "language": str, "lyrics": str})
    for i, chunk in enumerate(reader, 1):
        seen += len(chunk)
        chunk = chunk[chunk["language"] == "en"]
        if EXCLUDE_TAGS:
            chunk = chunk[~chunk["tag"].isin(EXCLUDE_TAGS)]
        chunk = chunk.dropna(subset=["title", "artist", "lyrics"])
        lyr = chunk["lyrics"].str.strip()
        chunk = chunk.assign(lyrics=lyr.str.slice(0, MAX_LYRICS_CHARS))[lyr.str.len() >= MIN_LYRICS_CHARS]
        chunk = chunk.drop(columns=["language"])
        chunk["views"] = pd.to_numeric(chunk["views"], errors="coerce").fillna(0).astype(np.int64)
        kept += len(chunk)
        pool = chunk if pool is None else pd.concat([pool, chunk], ignore_index=True)
        if pool_size and len(pool) > pool_size:
            pool = pool.nlargest(pool_size, "views")
        if i % 10 == 0:
            log.info("  %s rows read, %s English songs with lyrics so far (%.0fs)", f"{seen:,}", f"{kept:,}",
                     time.perf_counter() - t0)
    if pool is None or pool.empty:
        return None
    log.info("  read %s rows in %.0fs; %s English songs with lyrics", f"{seen:,}", time.perf_counter() - t0, f"{kept:,}")
    pool = pool.sort_values("views", ascending=False, kind="stable").reset_index(drop=True)
    pool["key"] = _key(pool["artist"], pool["title"])
    pool = pool.drop_duplicates("key")  # most-viewed version of each song wins
    if MAX_SONGS > 0:
        pool = pool.head(MAX_SONGS)
    log.info("  kept the top %s Genius songs by views (after dedupe)", f"{len(pool):,}")
    return pd.DataFrame({"title": pool["title"].astype(str), "artist": pool["artist"].astype(str),
                         "tag": pool["tag"].fillna("").astype(str), "views": pool["views"].to_numpy(),
                         "lyrics": pool["lyrics"].astype(str), "key": pool["key"]}).reset_index(drop=True)


def load_millsong() -> pd.DataFrame | None:
    if not LYRICS_CSV.exists():
        return None
    log.info("Reading %s", LYRICS_CSV.name)
    df = pd.read_csv(LYRICS_CSV, usecols=["artist", "song", "text"]).dropna(subset=["text", "song", "artist"])
    df = df[df["text"].str.strip().str.len() >= MIN_LYRICS_CHARS]
    return pd.DataFrame({"title": df["song"].astype(str), "artist": df["artist"].astype(str), "tag": "",
                         "views": np.zeros(len(df), dtype=np.int64), "lyrics": df["text"].astype(str),
                         "key": _key(df["artist"], df["song"])}).reset_index(drop=True)


def match_audio(songs: pd.DataFrame) -> tuple[pd.DataFrame, np.ndarray]:
    """Rows of the Spotify tracks table aligned to ``songs`` (NaN where unmatched) and a has-audio mask."""
    if not TRACKS_CSV.exists():
        log.info("No %s: every song is lyrics-only", TRACKS_CSV.name)
        empty = pd.DataFrame({c: np.full(len(songs), np.nan) for c in [*AUDIO_COLS, "track_genre"]})
        return empty, np.zeros(len(songs), dtype=bool)
    tracks = pd.read_csv(TRACKS_CSV).dropna(subset=["track_name", "artists"])
    # Most popular version first, so drop_duplicates keeps it.
    tracks = tracks.sort_values("popularity", ascending=False, kind="stable").reset_index(drop=True)
    t_title = tracks["track_name"].map(norm_title)
    t_full = tracks["artists"].map(norm_artist) + "|" + t_title
    t_first = tracks["artists"].map(first_artist) + "|" + t_title

    def lookup(keys: pd.Series) -> pd.Series:
        return pd.Series(keys.index, index=keys.values)[lambda s: ~s.index.duplicated()]

    l_first = songs["artist"].map(first_artist) + "|" + songs["key"].str.split("|", n=1).str[1]
    tier1 = songs["key"].map(lookup(t_full))
    tier2 = l_first.map(lookup(t_first))
    match = tier1.fillna(tier2)
    log.info("Audio matching: %s by artist+title, %s more by first artist+title", f"{int(tier1.notna().sum()):,}",
             f"{int((tier1.isna() & tier2.notna()).sum()):,}")
    rows = tracks.reindex(match.fillna(-1).astype(int).to_numpy()).reset_index(drop=True)
    return rows, match.notna().to_numpy()


def load_real() -> pd.DataFrame | None:
    sources = [df for df in (load_genius(), load_millsong()) if df is not None]
    if not sources:
        return None
    n_src = [len(d) for d in sources]
    # Genius first: on a duplicate it wins, because it carries views and a tag.
    songs = pd.concat(sources, ignore_index=True).drop_duplicates("key").reset_index(drop=True)
    log.info("Catalogue: %s songs after merging %s sources (%s; %s duplicates dropped)", f"{len(songs):,}", len(sources),
             " + ".join(f"{n:,}" for n in n_src), f"{sum(n_src) - len(songs):,}")
    rows, has_audio = match_audio(songs)
    tag = songs["tag"].replace("", np.nan)
    genre = rows["track_genre"].where(has_audio, tag.to_numpy()).fillna(UNKNOWN_GENRE).astype(str)
    return pd.DataFrame(
        {
            "title": songs["title"],
            "artist": songs["artist"],
            "genre": genre.to_numpy(),
            "views": songs["views"].to_numpy(dtype=np.int64),
            "lyrics": songs["lyrics"],
            **{c: rows[c].astype(float).to_numpy() for c in AUDIO_COLS},
            "has_audio": has_audio,
        }
    )


# --------------------------------------------------------------------------- demo
THEMES: dict[str, dict] = {
    "heartbreak": {
        "genre": "indie",
        "words": "tears goodbye rain rainy cold empty alone broken heart night miss memory window ghost fade "
        "silence letter grey sorry leave hollow cry crying sad blue lonely november umbrella shadows "
        "tired distance photograph quiet ache midnight",
        "audio": dict(danceability=(0.25, 0.5), energy=(0.15, 0.45), valence=(0.05, 0.3),
                      acousticness=(0.5, 0.95), tempo=(66, 98), speechiness=(0.02, 0.06)),
    },
    "gym": {
        "genre": "hip-hop",
        "words": "power grind crown fire rise stronger hustle champion run sweat iron limit king queen "
        "confident unstoppable level boss fight win winning pressure focus beast energy push heavy "
        "pride legacy gold motivated",
        "audio": dict(danceability=(0.65, 0.92), energy=(0.75, 0.98), valence=(0.45, 0.8),
                      acousticness=(0.0, 0.12), tempo=(118, 152), speechiness=(0.12, 0.35)),
    },
    "summer": {
        "genre": "pop",
        "words": "sun sunshine beach kiss golden summer waves sweet sugar smile june vacation cherry "
        "convertible daydream honey bright crush skin salt warm ocean together forever laugh "
        "dance dancing sparkle lemonade",
        "audio": dict(danceability=(0.6, 0.85), energy=(0.55, 0.85), valence=(0.65, 0.97),
                      acousticness=(0.05, 0.4), tempo=(100, 126), speechiness=(0.03, 0.08)),
    },
    "nightdrive": {
        "genre": "synthwave",
        "words": "neon highway city lights midnight chrome drive driving engine skyline electric static "
        "radio signal tunnel freeway rearview headlights pulse velocity glow downtown asphalt dream "
        "satellite night overdrive retro",
        "audio": dict(danceability=(0.5, 0.75), energy=(0.6, 0.85), valence=(0.3, 0.6),
                      acousticness=(0.0, 0.15), tempo=(96, 122), instrumentalness=(0.2, 0.8)),
    },
    "folk": {
        "genre": "folk",
        "words": "river mountain home fire wood valley harvest field grandmother porch wagon creek pine "
        "lantern prairie barn roots wild season orchard morning stone bread hearth wander road "
        "kitchen hands",
        "audio": dict(danceability=(0.35, 0.6), energy=(0.2, 0.5), valence=(0.35, 0.7),
                      acousticness=(0.7, 0.98), tempo=(76, 112), speechiness=(0.02, 0.05)),
    },
    "club": {
        "genre": "edm",
        "words": "bass floor tonight crowd jump drop hands loud speakers strobe party weekend body move "
        "rhythm sweat louder higher club dj euphoria rave lasers bounce shot wasted hype",
        "audio": dict(danceability=(0.72, 0.96), energy=(0.8, 0.99), valence=(0.4, 0.85),
                      acousticness=(0.0, 0.08), tempo=(120, 132), instrumentalness=(0.1, 0.7)),
    },
    "rebel": {
        "genre": "rock",
        "words": "rebel scream chains burn war riot blood thunder rage fist anthem revolution concrete "
        "broken wire freedom spit teeth smash flames system youth noise defiant gasoline siren "
        "wreck",
        "audio": dict(danceability=(0.3, 0.55), energy=(0.8, 0.99), valence=(0.2, 0.55),
                      acousticness=(0.0, 0.1), tempo=(130, 175), liveness=(0.15, 0.6)),
    },
    "calm": {
        "genre": "ambient",
        "words": "breathe ocean light float slow drift cloud stars calm still gentle feather moon tide "
        "peace soft hush glow dawn mist serene weightless lull horizon sky whisper bloom",
        "audio": dict(danceability=(0.15, 0.4), energy=(0.05, 0.3), valence=(0.25, 0.6),
                      acousticness=(0.55, 0.98), tempo=(60, 90), instrumentalness=(0.4, 0.95)),
    },
}

FILLER = ("love baby feel know time way tonight heart eyes yeah hold mind world gonna wanna "
          "said tell make think wait remember believe say hear walk").split()

SYLL = ["ka", "lo", "mi", "ra", "ve", "no", "sa", "ti", "el", "ar", "on", "lu", "ze", "ny", "or", "ia",
        "be", "co", "da", "fi", "ju", "ma", "pe", "qu", "ri", "so", "ta", "vy", "wi", "xo"]
ARTIST_FORMS = ["The {A}s", "{A} {B}", "{A}", "{A} & the {B}s", "{A}{b}", "DJ {A}", "{A} Club"]


def _cap(s: str) -> str:
    return s[:1].upper() + s[1:]


def _name(rng: random.Random) -> str:
    return _cap("".join(rng.choice(SYLL) for _ in range(rng.randint(2, 3))))


def generate_demo(n_songs: int = 640, seed: int = 7) -> pd.DataFrame:
    rng = random.Random(seed)
    nprng = np.random.default_rng(seed)
    theme_names = list(THEMES)
    # each artist mostly sticks to one theme
    artists = []
    for i in range(80):
        form = rng.choice(ARTIST_FORMS)
        artists.append((form.format(A=_name(rng), B=_name(rng), b=_name(rng).lower()), theme_names[i % len(theme_names)]))

    rows, seen_titles = [], set()
    for _ in range(n_songs):
        artist, theme = rng.choice(artists)
        if rng.random() < 0.25:  # artists occasionally cross over
            theme = rng.choice(theme_names)
        second = rng.choice([t for t in theme_names if t != theme])
        tw, sw = THEMES[theme]["words"].split(), THEMES[second]["words"].split()

        n_words = rng.randint(70, 140)
        bag = (
            [rng.choice(tw) for _ in range(int(n_words * 0.55))]
            + [rng.choice(sw) for _ in range(int(n_words * 0.25))]
            + [rng.choice(FILLER) for _ in range(int(n_words * 0.20))]
        )
        rng.shuffle(bag)

        title = f"{_cap(rng.choice(tw))} {_cap(rng.choice(tw + FILLER[:8]))}"
        if title in seen_titles or rng.random() < 0.3:
            title = _cap(rng.choice(tw)) if rng.random() < 0.5 else f"{_cap(rng.choice(tw))} ({_cap(rng.choice(sw))})"
        seen_titles.add(title)

        a = THEMES[theme]["audio"]
        feats = {}
        for c in AUDIO_COLS:
            lo, hi = a.get(c, (0.0, 0.1) if c != "liveness" else (0.05, 0.3))
            v = float(nprng.uniform(lo, hi) + nprng.normal(0, (hi - lo) * 0.08))
            feats[c] = float(np.clip(v, 0, 250 if c == "tempo" else 1))
        rows.append({"title": title, "artist": artist, "genre": THEMES[theme]["genre"], "lyrics": " ".join(bag), **feats,
                     "views": 0, "has_audio": True})
    return pd.DataFrame(rows)


def load_dataset() -> tuple[pd.DataFrame, str]:
    df = load_real()
    if df is not None:
        return df, "kaggle"
    return generate_demo(), "demo"
