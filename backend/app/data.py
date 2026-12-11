"""Dataset loading.

Real mode
---------
Drop the two Kaggle CSVs into ``backend/data``:

* ``spotify_millsongdata.csv``  (Spotify Million Song Dataset: artist, song, link, text)
* ``dataset.csv``               (Spotify Tracks Dataset: track_name, artists, track_genre, audio features...)

They are joined on a normalised (artist, title) key. Lyrics are only used to fit
the NLP models and are never returned by the API.

Demo mode
---------
If the CSVs are missing, a deterministic synthetic catalogue is generated so the
whole app runs out of the box. Titles, artists and "lyrics" are invented word
bags built from themed vocabularies (no real lyrics are bundled).
"""
from __future__ import annotations

import os
import random
import re
from pathlib import Path

import numpy as np
import pandas as pd

DATA_DIR = Path(os.getenv("RESONATE_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
LYRICS_CSV = DATA_DIR / "spotify_millsongdata.csv"
TRACKS_CSV = DATA_DIR / "dataset.csv"
MAX_SONGS = int(os.getenv("RESONATE_MAX_SONGS", "4000"))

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


def _norm_key(s: str) -> str:
    s = str(s).lower()
    s = re.sub(r"\(.*?\)|\[.*?\]", " ", s)
    s = re.split(r";|,| feat\.? | ft\.? ", s)[0]
    return re.sub(r"[^a-z0-9]+", "", s)


def load_real() -> pd.DataFrame | None:
    if not (LYRICS_CSV.exists() and TRACKS_CSV.exists()):
        return None
    lyrics = pd.read_csv(LYRICS_CSV, usecols=["artist", "song", "text"])
    tracks = pd.read_csv(TRACKS_CSV)
    lyrics["key"] = lyrics["artist"].map(_norm_key) + "|" + lyrics["song"].map(_norm_key)
    tracks["key"] = tracks["artists"].map(_norm_key) + "|" + tracks["track_name"].map(_norm_key)
    tracks = tracks.sort_values("popularity", ascending=False).drop_duplicates("key")
    df = lyrics.merge(tracks, on="key", how="inner").drop_duplicates("key")
    if df.empty:
        return None
    df = df.head(MAX_SONGS).reset_index(drop=True)
    return pd.DataFrame(
        {
            "title": df["song"].astype(str),
            "artist": df["artist"].astype(str),
            "genre": df["track_genre"].astype(str),
            "lyrics": df["text"].astype(str),
            **{c: df[c].astype(float) for c in AUDIO_COLS},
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
        rows.append({"title": title, "artist": artist, "genre": THEMES[theme]["genre"], "lyrics": " ".join(bag), **feats})
    return pd.DataFrame(rows)


def load_dataset() -> tuple[pd.DataFrame, str]:
    df = load_real()
    if df is not None:
        return df, "kaggle"
    return generate_demo(), "demo"
