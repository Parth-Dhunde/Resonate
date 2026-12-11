"""NLP + audio similarity engine.

Everything expensive (TF-IDF fit, scaling, embeddings, KMeans, t-SNE) runs once
and is cached to ``backend/cache`` with joblib.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.cluster import KMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.manifold import TSNE
from sklearn.preprocessing import MinMaxScaler, normalize

from .data import AUDIO_COLS, load_dataset

log = logging.getLogger("resonate")
CACHE_DIR = Path(os.getenv("RESONATE_CACHE_DIR", Path(__file__).resolve().parent.parent / "cache"))
EMBED_MODEL = "all-MiniLM-L6-v2"
N_CLUSTERS = int(os.getenv("RESONATE_CLUSTERS", "8"))
RADAR_COLS = ["danceability", "energy", "valence", "acousticness", "tempo"]

# Extra stop words common in lyrics that carry no meaning.
LYRIC_STOP = {"oh", "ooh", "la", "na", "yeah", "hey", "uh", "ah", "chorus", "verse", "gonna", "wanna",
              "gotta", "im", "dont", "cant", "youre", "ill", "ive", "thats", "aint", "let", "got"}
STOP_WORDS = list(ENGLISH_STOP_WORDS | LYRIC_STOP)

# Small mood lexicon used to expand free-text mood queries before TF-IDF matching.
MOOD_LEXICON = {
    "sad": "tears cry crying lonely blue broken empty hollow ache",
    "rainy": "rain umbrella grey november cold window",
    "rain": "rainy umbrella grey cold window",
    "night": "midnight night neon moon stars",
    "lonely": "alone empty silence distance",
    "happy": "smile sunshine bright laugh golden sweet",
    "summer": "sun beach waves june warm ocean",
    "confident": "crown king queen boss unstoppable pride",
    "gym": "power grind sweat iron stronger push beast",
    "energy": "power energy hype loud electric",
    "workout": "power grind sweat iron run push",
    "party": "party club floor crowd bass dance weekend",
    "dance": "dance dancing floor rhythm move body",
    "chill": "calm slow drift float soft gentle",
    "calm": "calm breathe peace still gentle serene",
    "sleep": "moon hush lull soft dream drift",
    "angry": "rage scream burn riot fist war",
    "rebel": "rebel riot revolution freedom defiant",
    "drive": "drive highway engine headlights freeway road",
    "driving": "drive highway engine headlights freeway road",
    "city": "city skyline downtown neon lights",
    "love": "love kiss heart together forever",
    "home": "home porch kitchen hearth roots",
    "nature": "river mountain valley pine field creek",
    "nostalgic": "memory photograph remember retro letter",
    "heartbreak": "broken heart goodbye tears leave miss",
}


def clean_lyrics(text: str) -> str:
    text = str(text).lower()
    text = re.sub(r"\[.*?\]|\(.*?\)", " ", text)  # [Chorus], (x2)
    text = re.sub(r"[^a-z\s']", " ", text)
    text = text.replace("'", "")
    return re.sub(r"\s+", " ", text).strip()


@dataclass
class Artifacts:
    df: pd.DataFrame
    source: str
    vectorizer: TfidfVectorizer
    X: sparse.csr_matrix  # L2-normalised TF-IDF
    A: np.ndarray  # scaled audio features (L2-normalised rows)
    A_scaled: np.ndarray  # scaled audio features (0..1)
    E: np.ndarray  # L2-normalised embeddings
    embedding_method: str
    svd: TruncatedSVD | None
    embed_svd: TruncatedSVD | None
    labels: np.ndarray
    coords: np.ndarray
    cluster_terms: list[list[str]]
    top_terms: list[list[str]]


class Engine:
    def __init__(self) -> None:
        self.a: Artifacts | None = None
        self._st_model = None

    # ------------------------------------------------------------------ fitting
    def load(self) -> None:
        df, source = load_dataset()
        df = df.reset_index(drop=True)
        key = hashlib.sha1(
            pd.util.hash_pandas_object(df[["title", "artist"]], index=False).values.tobytes()
            + f"{source}{N_CLUSTERS}{self._want_embeddings()}v4".encode()
        ).hexdigest()[:12]
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        path = CACHE_DIR / f"engine-{key}.joblib"
        if path.exists():
            log.info("Loading cached artifacts from %s", path)
            self.a = joblib.load(path)
        else:
            t0 = time.perf_counter()
            self.a = self._fit(df, source)
            joblib.dump(self.a, path, compress=3)
            log.info("Fitted engine on %d songs in %.1fs", len(df), time.perf_counter() - t0)
        if self.a.embedding_method == EMBED_MODEL:
            self._st_model = self._load_st()

    @staticmethod
    def _want_embeddings() -> bool:
        return os.getenv("RESONATE_EMBEDDINGS", "1") != "0"

    def _load_st(self):
        if not self._want_embeddings():
            return None
        try:
            from sentence_transformers import SentenceTransformer  # type: ignore

            return SentenceTransformer(EMBED_MODEL)
        except Exception as exc:  # pragma: no cover - optional dependency
            log.warning("sentence-transformers unavailable (%s); using LSA embeddings", exc)
            return None

    def _fit(self, df: pd.DataFrame, source: str) -> Artifacts:
        df = df.copy()
        df["clean"] = df["lyrics"].map(clean_lyrics)
        df = df[df["clean"].str.len() > 20].reset_index(drop=True)

        vec = TfidfVectorizer(stop_words=STOP_WORDS, max_features=5000, min_df=2, sublinear_tf=True)
        X = vec.fit_transform(df["clean"]).tocsr()

        A_scaled = MinMaxScaler().fit_transform(df[AUDIO_COLS].astype(float).fillna(0.0))
        # Mean-centre before cosine: raw MinMax vectors are all-positive, so their cosines bunch near 1.
        A = normalize(A_scaled - A_scaled.mean(axis=0))

        n_comp = max(2, min(100, X.shape[1] - 1, X.shape[0] - 1))
        svd = TruncatedSVD(n_components=n_comp, random_state=42)
        lsa = normalize(svd.fit_transform(X))

        model = self._load_st()
        embed_svd = None
        if model is not None:
            E = model.encode(df["clean"].str.slice(0, 2000).tolist(), batch_size=64, normalize_embeddings=True,
                             show_progress_bar=False)
            method = EMBED_MODEL
        else:
            # Lower-rank LSA captures broader topical similarity than raw TF-IDF.
            embed_svd = TruncatedSVD(n_components=max(2, min(24, n_comp)), random_state=7)
            E = normalize(embed_svd.fit_transform(X))
            method = "lsa-fallback"

        k = min(N_CLUSTERS, len(df))
        labels = KMeans(n_clusters=k, n_init=10, random_state=42).fit_predict(lsa)

        tsne_in = lsa[:, : min(50, lsa.shape[1])]
        coords = TSNE(n_components=2, perplexity=min(30, max(5, len(df) // 20)), init="pca",
                      random_state=42).fit_transform(tsne_in)
        coords = coords - coords.mean(axis=0)
        coords = coords / np.abs(coords).max()

        vocab = vec.get_feature_names_out()
        cluster_terms = []
        for c in range(k):
            centroid = np.asarray(X[labels == c].mean(axis=0)).ravel()
            cluster_terms.append([str(vocab[i]) for i in centroid.argsort()[::-1][:4]])

        top_terms = []
        for i in range(X.shape[0]):
            row = X.getrow(i)
            order = np.argsort(row.data)[::-1][:8]
            top_terms.append([str(vocab[row.indices[j]]) for j in order])

        self._st_model = model
        return Artifacts(df=df.drop(columns=["lyrics"]), source=source, vectorizer=vec, X=X, A=A,
                         A_scaled=A_scaled, E=np.asarray(E, dtype=np.float32), embedding_method=method,
                         svd=svd, embed_svd=embed_svd, labels=labels, coords=coords, cluster_terms=cluster_terms, top_terms=top_terms)

    # ------------------------------------------------------------------ helpers
    @property
    def n(self) -> int:
        return len(self.a.df)

    def song(self, i: int) -> dict:
        a = self.a
        r = a.df.iloc[i]
        return {
            "id": int(i),
            "title": str(r["title"]),
            "artist": str(r["artist"]),
            "genre": str(r["genre"]),
            "cluster": int(a.labels[i]),
            "keywords": a.top_terms[i],
            "audio_features": {c: round(float(r[c]), 3) for c in RADAR_COLS},
            "audio_norm": {c: round(float(a.A_scaled[i, AUDIO_COLS.index(c)]), 3) for c in RADAR_COLS},
        }

    def _shared_keywords(self, i: int, j: int, k: int = 6) -> list[dict]:
        prod = self.a.X.getrow(i).multiply(self.a.X.getrow(j)).tocsr()
        if prod.nnz == 0:
            return []
        order = np.argsort(prod.data)[::-1][:k]
        vocab = self.a.vectorizer.get_feature_names_out()
        top = prod.data[order[0]]
        return [{"term": str(vocab[prod.indices[o]]), "weight": round(float(prod.data[o] / top), 3)} for o in order]

    @staticmethod
    def _top(scores: np.ndarray, n: int, exclude: int | None = None) -> np.ndarray:
        s = scores.copy()
        if exclude is not None:
            s[exclude] = -np.inf
        n = min(n, len(s) - (1 if exclude is not None else 0))
        idx = np.argpartition(-s, n - 1)[:n]
        return idx[np.argsort(-s[idx])]

    def lyric_sims(self, i: int) -> np.ndarray:
        return (self.a.X @ self.a.X.getrow(i).T).toarray().ravel()

    def audio_sims(self, i: int) -> np.ndarray:
        return np.clip(self.a.A @ self.a.A[i], 0, 1)

    def embed_sims(self, i: int) -> np.ndarray:
        return self.a.E @ self.a.E[i]

    # ------------------------------------------------------------------ API ops
    def search(self, q: str, limit: int = 8) -> list[dict]:
        df = self.a.df
        q = q.strip().lower()
        if not q:
            idx = np.random.default_rng(len(df)).choice(len(df), size=min(limit, len(df)), replace=False)
            return [self.song(int(i)) for i in idx]
        title, artist = df["title"].str.lower(), df["artist"].str.lower()
        mask = title.str.contains(q, regex=False) | artist.str.contains(q, regex=False)
        hits = df[mask].copy()
        hits["rank"] = (~title[mask].str.startswith(q)).astype(int) * 2 + (~artist[mask].str.startswith(q)).astype(int)
        return [self.song(int(i)) for i in hits.sort_values(["rank", "title"]).index[:limit]]

    def recommend(self, i: int, w: float = 0.6, n: int = 10) -> dict:
        lyr, aud = self.lyric_sims(i), self.audio_sims(i)
        hyb = w * lyr + (1 - w) * aud
        results = []
        for j in self._top(hyb, n, exclude=i):
            results.append({
                **self.song(int(j)),
                "lyric_score": round(float(lyr[j]), 4),
                "audio_score": round(float(aud[j]), 4),
                "hybrid_score": round(float(hyb[j]), 4),
                "shared_keywords": self._shared_keywords(i, int(j)),
            })
        return {"seed": self.song(i), "weights": {"lyrics": w, "audio": round(1 - w, 3)}, "results": results}

    def _query_vectors(self, query: str) -> tuple[sparse.csr_matrix, np.ndarray, list[str]]:
        base = clean_lyrics(query).split()
        expanded = list(base)
        for t in base:
            expanded += MOOD_LEXICON.get(t, "").split()
        qv = normalize(self.a.vectorizer.transform([" ".join(expanded)]))
        if self._st_model is not None:
            qe = self._st_model.encode([query], normalize_embeddings=True)[0]
        else:
            qe = normalize(self.a.embed_svd.transform(qv))[0] if self.a.embed_svd is not None else np.zeros(self.a.E.shape[1])
        vocab = set(self.a.vectorizer.vocabulary_)
        return qv, qe, [t for t in dict.fromkeys(expanded) if t in vocab]

    def mood(self, query: str, n: int = 12) -> dict:
        qv, qe, terms = self._query_vectors(query)
        tf = (self.a.X @ qv.T).toarray().ravel()
        em = self.a.E @ qe
        score = 0.65 * tf + 0.35 * np.clip(em, 0, None)
        vocab = self.a.vectorizer.get_feature_names_out()
        results = []
        for j in self._top(score, n):
            if score[j] <= 0.01:
                continue
            prod = self.a.X.getrow(int(j)).multiply(qv).tocsr()
            order = np.argsort(prod.data)[::-1][:6]
            results.append({
                **self.song(int(j)),
                "score": round(float(score[j]), 4),
                "tfidf_score": round(float(tf[j]), 4),
                "embedding_score": round(float(em[j]), 4),
                "matched_keywords": [str(vocab[prod.indices[o]]) for o in order],
            })
        return {"query": query, "query_terms": terms, "embedding_method": self.a.embedding_method, "results": results}

    def compare(self, i: int, n: int = 10) -> dict:
        seed = self.song(i)

        def run(fn):
            t0 = time.perf_counter()
            s = fn(i)
            idx = self._top(s, n, exclude=i)
            ms = (time.perf_counter() - t0) * 1000
            res = [{**self.song(int(j)), "score": round(float(s[j]), 4)} for j in idx]
            metrics = {
                "genre_match_pct": round(100 * float(np.mean([r["genre"] == seed["genre"] for r in res])), 1) if res else 0,
                "avg_score": round(float(np.mean([r["score"] for r in res])), 4) if res else 0,
                "response_ms": round(ms, 2),
            }
            return res, metrics

        tf_res, tf_m = run(self.lyric_sims)
        em_res, em_m = run(self.embed_sims)
        overlap = sorted({r["id"] for r in tf_res} & {r["id"] for r in em_res})
        return {
            "seed": seed,
            "tfidf_results": tf_res,
            "embedding_results": em_res,
            "overlap": overlap,
            "metrics": {"tfidf": tf_m, "embedding": em_m, "overlap_pct": round(100 * len(overlap) / max(1, n), 1)},
            "embedding_method": self.a.embedding_method,
        }

    def clusters(self) -> dict:
        a = self.a
        points = [
            {"id": int(i), "x": round(float(a.coords[i, 0]), 4), "y": round(float(a.coords[i, 1]), 4),
             "cluster": int(a.labels[i]), "title": str(a.df.iloc[i]["title"]), "artist": str(a.df.iloc[i]["artist"]),
             "genre": str(a.df.iloc[i]["genre"])}
            for i in range(self.n)
        ]
        clusters = [
            {"id": c, "label": " · ".join(t[:3]), "terms": t, "size": int((a.labels == c).sum())}
            for c, t in enumerate(a.cluster_terms)
        ]
        return {"points": points, "clusters": clusters}

    def stats(self) -> dict:
        return {
            "songs": self.n,
            "vocabulary": len(self.a.vectorizer.vocabulary_),
            "clusters": len(self.a.cluster_terms),
            "source": self.a.source,
            "embedding_method": self.a.embedding_method,
        }


engine = Engine()
