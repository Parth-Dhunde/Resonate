"""NLP + audio similarity engine.

Everything expensive (TF-IDF fit, scaling, embeddings, nearest-neighbour index, KMeans,
t-SNE) runs once and is cached to ``backend/cache`` with joblib. The cache key is derived
from the source CSVs' size + modification time (plus engine settings), so a warm start
never re-reads the CSVs.

Every song with lyrics is indexed; only some have Spotify audio features
(``has_audio``). Hybrid scores fall back to the lyric score when either song of
a pair has no audio features.

Sized for a few hundred thousand songs: TF-IDF stays sparse (float32), embeddings are
stored as float16 and searched through an HNSW index (FAISS) when available, and per-song
keywords are stored as vocabulary indices.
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

from .data import AUDIO_COLS, UNKNOWN_GENRE, fingerprint, load_dataset

log = logging.getLogger("resonate")
logging.getLogger("faiss.loader").setLevel(logging.WARNING)  # it logs every CPU-feature probe at INFO
CACHE_DIR = Path(os.getenv("RESONATE_CACHE_DIR", Path(__file__).resolve().parent.parent / "cache"))
EMBED_MODEL = "all-MiniLM-L6-v2"
N_CLUSTERS = int(os.getenv("RESONATE_CLUSTERS", "8"))
RADAR_COLS = ["danceability", "energy", "valence", "acousticness", "tempo"]
# Bump when the fitted artifacts change shape or meaning.
ENGINE_VERSION = "v6"
# t-SNE is fitted on at most this many songs; the rest are placed from their nearest fitted neighbours.
TSNE_MAX = int(os.getenv("RESONATE_TSNE_MAX", "12000"))
# The Universe map shows this many songs (the most viewed); clusters themselves cover every song.
MAP_POINTS = int(os.getenv("RESONATE_MAP_POINTS", "25000"))
# Below this many songs exact embedding search is already instant, so no ANN index is built.
ANN_MIN_SONGS = 20000
N_TOP_TERMS = 8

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


class VectorIndex:
    """Cosine nearest-neighbour search over L2-normalised float16 embeddings.

    Uses a FAISS HNSW graph when faiss is installed and the catalogue is large; otherwise
    exact search in float32 chunks (a few ms for a few hundred thousand 24-d vectors).
    """

    def __init__(self, E: np.ndarray, blob: np.ndarray | None) -> None:
        self.E = E
        self.ann = None
        if blob is not None:
            try:
                import faiss  # type: ignore

                self.ann = faiss.deserialize_index(blob)
            except Exception as exc:  # pragma: no cover - faiss removed after the cache was built
                log.warning("Could not load the HNSW index (%s); using exact embedding search", exc)

    @property
    def kind(self) -> str:
        return "hnsw" if self.ann is not None else "exact"

    @staticmethod
    def build(E: np.ndarray) -> np.ndarray | None:
        if len(E) < ANN_MIN_SONGS:
            return None
        try:
            import faiss  # type: ignore
        except ImportError:
            log.info("  faiss not installed: embedding search will be exact")
            return None
        ix = faiss.IndexHNSWFlat(E.shape[1], 32, faiss.METRIC_INNER_PRODUCT)
        ix.hnsw.efConstruction = 80
        for start in range(0, len(E), 100_000):
            ix.add(np.ascontiguousarray(E[start:start + 100_000], dtype=np.float32))
            log.info("  indexed %s / %s", f"{min(start + 100_000, len(E)):,}", f"{len(E):,}")
        return faiss.serialize_index(ix)

    def search(self, q: np.ndarray, k: int, exclude: int | None = None) -> tuple[np.ndarray, np.ndarray]:
        """Top-k (ids, cosine scores), best first."""
        q = np.asarray(q, dtype=np.float32)
        want = k + (1 if exclude is not None else 0)
        if self.ann is not None:
            self.ann.hnsw.efSearch = max(64, 2 * want)
            D, I = self.ann.search(q[None, :], want)
            ids, scores = I[0], D[0]
        else:
            scores = np.concatenate([self.E[s:s + 200_000].astype(np.float32) @ q for s in range(0, len(self.E), 200_000)])
            ids = np.argpartition(-scores, min(want, len(scores)) - 1)[:want]
            ids = ids[np.argsort(-scores[ids])]
            scores = scores[ids]
        keep = (ids >= 0) & (ids != (-1 if exclude is None else exclude))
        return ids[keep][:k], scores[keep][:k]

    def scores(self, ids: np.ndarray, q: np.ndarray) -> np.ndarray:
        return self.E[ids].astype(np.float32) @ np.asarray(q, dtype=np.float32)


@dataclass
class Artifacts:
    df: pd.DataFrame  # title, artist, genre, views, audio columns, has_audio
    source: str
    has_audio: np.ndarray  # bool per song: Spotify audio features matched
    vectorizer: TfidfVectorizer
    X: sparse.csr_matrix  # L2-normalised TF-IDF, float32
    A: np.ndarray  # scaled, mean-centred, L2-normalised audio features (zeros where no audio)
    A_scaled: np.ndarray  # scaled audio features (0..1)
    E: np.ndarray  # L2-normalised embeddings, float16
    embedding_method: str
    embed_svd: TruncatedSVD | None
    ann_blob: np.ndarray | None  # serialised FAISS HNSW index over E
    labels: np.ndarray
    coords: np.ndarray
    cluster_terms: list[list[str]]
    top_terms: np.ndarray  # (n, N_TOP_TERMS) vocabulary indices, -1 padded


class Engine:
    def __init__(self) -> None:
        self.a: Artifacts | None = None
        self._st_model = None
        self.index: VectorIndex | None = None

    # ------------------------------------------------------------------ fitting
    def load(self) -> None:
        settings = (f"{fingerprint()}|k={N_CLUSTERS}|emb={self._want_embeddings()}|tsne={TSNE_MAX}"
                    f"|ann={self._ann_available()}|{ENGINE_VERSION}")
        key = hashlib.sha1(settings.encode()).hexdigest()[:12]
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        path = CACHE_DIR / f"engine-{key}.joblib"
        t0 = time.perf_counter()
        if path.exists():
            log.info("Loading cached artifacts from %s", path)
            self.a = joblib.load(path)
            log.info("Loaded cache in %.1fs", time.perf_counter() - t0)
        else:
            log.info("No cache for the current data (%s); fitting from scratch", path.name)
            df, source = load_dataset()
            self.a = self._fit(df.reset_index(drop=True), source)
            log.info("Fitted engine on %s songs in %.1fs", f"{len(self.a.df):,}", time.perf_counter() - t0)
            t1 = time.perf_counter()
            tmp = path.with_suffix(".tmp")
            joblib.dump(self.a, tmp, compress=1)
            tmp.replace(path)
            log.info("Wrote cache (%.0f MB) in %.1fs", path.stat().st_size / 1e6, time.perf_counter() - t1)
            for stale in CACHE_DIR.glob("engine-*.joblib"):
                if stale != path:
                    stale.unlink(missing_ok=True)
        self._prepare()
        s = self.stats()
        log.info("%s songs, %s with audio features (%s%%) [source: %s, embeddings: %s, search: %s]",
                 f"{s['songs']:,}", f"{s['songs_with_audio']:,}", f"{s['audio_match_pct']:g}", s["source"],
                 s["embedding_method"], self.index.kind)
        if self.a.embedding_method == EMBED_MODEL:
            self._st_model = self._load_st()

    def _prepare(self) -> None:
        """Per-process lookups derived from the artifacts (cheap, not cached on disk)."""
        df = self.a.df
        self.index = VectorIndex(self.a.E, self.a.ann_blob)
        self._vocab = self.a.vectorizer.get_feature_names_out()
        self._views = df["views"].to_numpy(dtype=np.int64)
        self._title_lc = df["title"].str.lower().to_numpy(dtype=object)
        self._artist_lc = df["artist"].str.lower().to_numpy(dtype=object)
        # One "title artist" line per song in a single string: token search runs as one C-level regex scan.
        lines = [f"{t} {a}" for t, a in zip(self._title_lc, self._artist_lc)]
        self._starts = np.cumsum([0] + [len(x) + 1 for x in lines[:-1]], dtype=np.int64)
        self._blob = "\n".join(lines)

    @staticmethod
    def _want_embeddings() -> bool:
        return os.getenv("RESONATE_EMBEDDINGS", "1") != "0"

    @staticmethod
    def _ann_available() -> bool:
        try:
            import faiss  # type: ignore  # noqa: F401

            return True
        except ImportError:
            return False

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
        step = _Steps()
        df = df.copy()
        step("Cleaning lyrics for %s songs", f"{len(df):,}")
        clean = df.pop("lyrics").map(clean_lyrics)
        keep = (clean.str.len() > 20).to_numpy()
        df, clean = df[keep].reset_index(drop=True), clean[keep].reset_index(drop=True)
        has_audio = df["has_audio"].to_numpy(dtype=bool)
        log.info("  %s songs kept, %s with audio features", f"{len(df):,}", f"{int(has_audio.sum()):,}")

        step("TF-IDF")
        vec = TfidfVectorizer(stop_words=STOP_WORDS, max_features=5000, min_df=2, sublinear_tf=True, dtype=np.float32)
        X = vec.fit_transform(clean).tocsr()
        log.info("  %s x %s sparse matrix, %s non-zeros (%.0f MB)", f"{X.shape[0]:,}", f"{X.shape[1]:,}", f"{X.nnz:,}",
                 (X.data.nbytes + X.indices.nbytes + X.indptr.nbytes) / 1e6)

        step("Scaling audio features")
        A_scaled = np.zeros((len(df), len(AUDIO_COLS)), dtype=np.float32)
        A = np.zeros_like(A_scaled)
        if has_audio.any():
            A_scaled[has_audio] = MinMaxScaler().fit_transform(df.loc[has_audio, AUDIO_COLS].astype(float).fillna(0.0))
            # Mean-centre before cosine: raw MinMax vectors are all-positive, so their cosines bunch near 1.
            A[has_audio] = normalize(A_scaled[has_audio] - A_scaled[has_audio].mean(axis=0))

        step("LSA (TruncatedSVD)")
        n_comp = max(2, min(100, X.shape[1] - 1, X.shape[0] - 1))
        svd = TruncatedSVD(n_components=n_comp, random_state=42)
        lsa = normalize(svd.fit_transform(X)).astype(np.float32)

        model = self._load_st()
        embed_svd = None
        if model is not None:
            step("Sentence embeddings (%s)", EMBED_MODEL)
            texts = clean.str.slice(0, 2000).tolist()
            chunk, parts, t_emb = 4096, [], time.perf_counter()
            for start in range(0, len(texts), chunk):
                parts.append(model.encode(texts[start:start + chunk], batch_size=64, normalize_embeddings=True,
                                          show_progress_bar=False).astype(np.float16))
                done = min(start + chunk, len(texts))
                el = time.perf_counter() - t_emb
                log.info("  embedded %s / %s (%.0fs elapsed, ~%.0fs left)", f"{done:,}", f"{len(texts):,}", el,
                         el / done * (len(texts) - done))
            E = np.vstack(parts)
            method = EMBED_MODEL
        else:
            step("LSA embeddings (sentence-transformers not installed)")
            # Lower-rank LSA captures broader topical similarity than raw TF-IDF.
            embed_svd = TruncatedSVD(n_components=max(2, min(24, n_comp)), random_state=7)
            E = normalize(embed_svd.fit_transform(X)).astype(np.float16)
            method = "lsa-fallback"
        del clean

        step("Nearest-neighbour index for embeddings")
        ann_blob = VectorIndex.build(E)

        k = min(N_CLUSTERS, len(df))
        step("KMeans (k=%d)", k)
        labels = KMeans(n_clusters=k, n_init=4, random_state=42).fit_predict(lsa).astype(np.int32)

        coords = self._map_coords(lsa, step)
        del lsa

        step("Cluster labels and keywords")
        vocab = vec.get_feature_names_out()
        cluster_terms = []
        for c in range(k):
            centroid = np.asarray(X[labels == c].mean(axis=0)).ravel()
            cluster_terms.append([str(vocab[i]) for i in centroid.argsort()[::-1][:4]])

        top_terms = np.full((X.shape[0], N_TOP_TERMS), -1, dtype=np.int32)
        for i in range(X.shape[0]):
            lo, hi = X.indptr[i], X.indptr[i + 1]
            order = np.argsort(X.data[lo:hi])[::-1][:N_TOP_TERMS]
            top_terms[i, : len(order)] = X.indices[lo + order]
        step.done()

        self._st_model = model
        return Artifacts(df=df, source=source, has_audio=has_audio, vectorizer=vec, X=X, A=A, A_scaled=A_scaled, E=E,
                         embedding_method=method, embed_svd=embed_svd, ann_blob=ann_blob, labels=labels,
                         coords=coords.astype(np.float32), cluster_terms=cluster_terms, top_terms=top_terms)

    @staticmethod
    def _map_coords(lsa: np.ndarray, step: "_Steps") -> np.ndarray:
        """2-D map coordinates. t-SNE on up to TSNE_MAX songs; any others sit near their closest fitted songs."""
        n = len(lsa)
        tsne_in = lsa[:, : min(50, lsa.shape[1])]
        fit_idx = np.arange(n)
        if n > TSNE_MAX:
            fit_idx = np.sort(np.random.default_rng(42).choice(n, size=TSNE_MAX, replace=False))
        step("t-SNE on %s songs (the slowest step; t-SNE reports progress below)", f"{len(fit_idx):,}")
        emb = TSNE(n_components=2, perplexity=min(30, max(5, len(fit_idx) // 20)), init="pca", random_state=42,
                   verbose=1 if len(fit_idx) > 2000 else 0).fit_transform(tsne_in[fit_idx])
        coords = np.empty((n, 2), dtype=np.float64)
        coords[fit_idx] = emb
        rest = np.setdiff1d(np.arange(n), fit_idx)
        if len(rest):
            step("Placing the other %s songs next to their nearest t-SNE neighbours", f"{len(rest):,}")
            dist, nbr = _cosine_knn(tsne_in[fit_idx], tsne_in[rest], 5)
            wts = 1.0 / (dist + 1e-3)
            coords[rest] = (emb[nbr] * wts[..., None]).sum(axis=1) / wts.sum(axis=1, keepdims=True)
            # Small jitter so songs sharing the same neighbours don't stack on one pixel.
            spread = emb.std(axis=0) * 0.01
            coords[rest] += np.random.default_rng(7).normal(0, 1, size=(len(rest), 2)) * spread
        coords = coords - coords.mean(axis=0)
        return coords / np.abs(coords).max()

    # ------------------------------------------------------------------ helpers
    @property
    def n(self) -> int:
        return len(self.a.df)

    def song(self, i: int) -> dict:
        a = self.a
        r = a.df.iloc[i]
        audio = bool(a.has_audio[i])
        # Songs without matched audio report 0.0 features; clients should check has_audio.
        return {
            "id": int(i),
            "title": str(r["title"]),
            "artist": str(r["artist"]),
            "genre": str(r["genre"]),
            "views": int(r["views"]),
            "cluster": int(a.labels[i]),
            "keywords": [str(self._vocab[t]) for t in a.top_terms[i] if t >= 0],
            "has_audio": audio,
            "audio_features": {c: round(float(r[c]), 3) if audio else 0.0 for c in RADAR_COLS},
            "audio_norm": {c: round(float(a.A_scaled[i, AUDIO_COLS.index(c)]), 3) if audio else 0.0 for c in RADAR_COLS},
        }

    def _shared_keywords(self, i: int, j: int, k: int = 6) -> list[dict]:
        prod = self.a.X.getrow(i).multiply(self.a.X.getrow(j)).tocsr()
        if prod.nnz == 0:
            return []
        order = np.argsort(prod.data)[::-1][:k]
        top = prod.data[order[0]]
        return [{"term": str(self._vocab[prod.indices[o]]), "weight": round(float(prod.data[o] / top), 3)} for o in order]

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

    # ------------------------------------------------------------------ API ops
    def _token_rows(self, token: str) -> np.ndarray:
        pos = np.fromiter((m.start() for m in re.finditer(re.escape(token), self._blob)), dtype=np.int64)
        return np.unique(np.searchsorted(self._starts, pos, side="right") - 1)

    def search(self, q: str, limit: int = 8) -> list[dict]:
        q = " ".join(q.strip().lower().split())
        if not q:
            # Featured picks: popular songs, preferring ones with audio features so the hybrid score is in play.
            pool = np.flatnonzero(self.a.has_audio)
            if len(pool) < limit:
                pool = np.arange(self.n)
            pool = pool[np.argsort(-self._views[pool], kind="stable")[:400]]
            idx = np.random.default_rng(self.n).choice(pool, size=min(limit, len(pool)), replace=False)
            return [self.song(int(i)) for i in idx]
        # Every token must appear somewhere in "title artist" ("adele hello" finds Hello by Adele).
        rows = None
        for tok in sorted(set(q.split()), key=len, reverse=True):
            hit = self._token_rows(tok)
            rows = hit if rows is None else np.intersect1d(rows, hit, assume_unique=True)
            if not len(rows):
                return []
        if len(rows) > 20000:  # very generic query: only the most popular matches can make the list anyway
            rows = rows[np.argpartition(-self._views[rows], 20000)[:20000]]
        titles, artists = self._title_lc[rows], self._artist_lc[rows]
        # Match quality first (exact title, title prefix, artist prefix, anywhere), then popularity.
        tier = np.array([0 if t == q else 1 if t.startswith(q) else 2 if a.startswith(q) or q.startswith(a + " ") else 3
                         for t, a in zip(titles, artists)], dtype=np.int8)
        order = np.lexsort((-self._views[rows], tier))[:limit]
        return [self.song(int(i)) for i in rows[order]]

    def recommend(self, i: int, w: float = 0.6, n: int = 10) -> dict:
        lyr = self.lyric_sims(i)
        # Audio only counts when both songs have it; otherwise the pair is scored on lyrics alone.
        both = self.a.has_audio & self.a.has_audio[i]
        aud = np.where(both, self.audio_sims(i), 0.0)
        hyb = np.where(both, w * lyr + (1 - w) * aud, lyr)
        results = []
        for j in self._top(hyb, n, exclude=i):
            results.append({
                **self.song(int(j)),
                "has_audio": bool(both[j]),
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
        vocab = self.a.vectorizer.vocabulary_
        return qv, qe, [t for t in dict.fromkeys(expanded) if t in vocab]

    def mood(self, query: str, n: int = 12) -> dict:
        qv, qe, terms = self._query_vectors(query)
        tf_all = (self.a.X @ qv.T).toarray().ravel()
        # Score the union of the best TF-IDF and best embedding candidates exactly.
        pool = max(400, 20 * n)
        em_ids, _ = self.index.search(qe, pool)
        cand = np.union1d(self._top(tf_all, pool), em_ids)
        tf, em = tf_all[cand], self.index.scores(cand, qe)
        score = 0.65 * tf + 0.35 * np.clip(em, 0, None)
        results = []
        for c in self._top(score, n):
            if score[c] <= 0.01:
                continue
            j = int(cand[c])
            prod = self.a.X.getrow(j).multiply(qv).tocsr()
            order = np.argsort(prod.data)[::-1][:6]
            results.append({
                **self.song(j),
                "score": round(float(score[c]), 4),
                "tfidf_score": round(float(tf[c]), 4),
                "embedding_score": round(float(em[c]), 4),
                "matched_keywords": [str(self._vocab[prod.indices[o]]) for o in order],
            })
        return {"query": query, "query_terms": terms, "embedding_method": self.a.embedding_method, "results": results}

    def compare(self, i: int, n: int = 10) -> dict:
        seed = self.song(i)
        # Genre is the Spotify genre or the Genius tag; some songs have neither.
        known = seed["genre"] != UNKNOWN_GENRE

        def finish(ids: np.ndarray, scores: np.ndarray, t0: float):
            ms = (time.perf_counter() - t0) * 1000
            res = [{**self.song(int(j)), "score": round(float(s), 4)} for j, s in zip(ids, scores)]
            metrics = {
                "genre_match_pct": round(100 * float(np.mean([r["genre"] == seed["genre"] for r in res])), 1) if res and known else 0,
                "avg_score": round(float(np.mean([r["score"] for r in res])), 4) if res else 0,
                "response_ms": round(ms, 2),
            }
            return res, metrics

        t0 = time.perf_counter()
        lyr = self.lyric_sims(i)
        top = self._top(lyr, n, exclude=i)
        tf_res, tf_m = finish(top, lyr[top], t0)
        t0 = time.perf_counter()
        em_ids, em_scores = self.index.search(self.a.E[i].astype(np.float32), n, exclude=i)
        em_res, em_m = finish(em_ids, em_scores, t0)
        overlap = sorted({r["id"] for r in tf_res} & {r["id"] for r in em_res})
        return {
            "seed": seed,
            "tfidf_results": tf_res,
            "embedding_results": em_res,
            "overlap": overlap,
            "metrics": {"tfidf": tf_m, "embedding": em_m, "overlap_pct": round(100 * len(overlap) / max(1, n), 1)},
            "embedding_method": self.a.embedding_method,
        }

    def map_ids(self) -> np.ndarray:
        """Songs shown on the Universe map: all of them, or the MAP_POINTS most viewed (sorted by id)."""
        if self.n <= MAP_POINTS:  # the map shows the most-viewed songs; cluster sizes still count everyone
            return np.arange(self.n)
        return np.sort(np.argsort(-self._views, kind="stable")[:MAP_POINTS])

    def clusters(self) -> dict:
        a = self.a
        ids = self.map_ids()
        xs, ys = np.round(a.coords[ids, 0].astype(float), 4).tolist(), np.round(a.coords[ids, 1].astype(float), 4).tolist()
        labels = a.labels[ids].tolist()
        df = a.df.iloc[ids]
        titles, artists, genres = (df[c].astype(str).tolist() for c in ("title", "artist", "genre"))
        points = [
            {"id": int(ids[k]), "x": xs[k], "y": ys[k], "cluster": labels[k], "title": titles[k], "artist": artists[k],
             "genre": genres[k]}
            for k in range(len(ids))
        ]
        clusters = [
            {"id": c, "label": " · ".join(t[:3]), "terms": t, "size": int((a.labels == c).sum())}
            for c, t in enumerate(a.cluster_terms)
        ]
        return {"points": points, "clusters": clusters}

    def stats(self) -> dict:
        return {
            "songs": self.n,
            "songs_with_audio": int(self.a.has_audio.sum()),
            "lyrics_only": int(self.n - self.a.has_audio.sum()),
            "audio_match_pct": round(100 * float(self.a.has_audio.mean()), 1) if self.n else 0.0,
            "vocabulary": len(self.a.vectorizer.vocabulary_),
            "clusters": len(self.a.cluster_terms),
            "source": self.a.source,
            "embedding_method": self.a.embedding_method,
        }


def _cosine_knn(base: np.ndarray, queries: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
    """Exact k nearest neighbours by cosine distance: FAISS when available (much faster), else scikit-learn."""
    try:
        import faiss  # type: ignore
    except ImportError:
        from sklearn.neighbors import NearestNeighbors

        return NearestNeighbors(n_neighbors=k, metric="cosine").fit(base).kneighbors(queries)
    b = normalize(base).astype(np.float32)
    ix = faiss.IndexFlatIP(b.shape[1])
    ix.add(b)
    sims, nbr = ix.search(normalize(queries).astype(np.float32), k)
    return 1.0 - sims, nbr


class _Steps:
    """Logs each fitting step with the time the previous one took."""

    def __init__(self) -> None:
        self.t0 = self.t = time.perf_counter()
        self.n = 0
        self.prev: str | None = None

    def _close(self) -> None:
        if self.prev is not None:
            log.info("  ...%s took %.1fs", self.prev, time.perf_counter() - self.t)

    def __call__(self, msg: str, *args) -> None:
        self._close()
        self.n += 1
        self.prev = (msg % args).split(" (")[0]
        self.t = time.perf_counter()
        log.info("[fit %d] " + msg, self.n, *args)

    def done(self) -> None:
        self._close()
        self.prev = None


engine = Engine()
