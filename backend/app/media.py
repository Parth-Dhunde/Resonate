"""Album art and 30-second previews from Deezer's public API (no key needed).

* A song is matched once via ``/search`` and the match (Deezer track id, covers, link) is
  stored in SQLite, keyed by the normalised artist + title so it survives catalogue rebuilds.
  "No confident match" is stored too, and retried after ``NEGATIVE_TTL``.
* Preview URLs are signed and expire, so they are never stored on disk: they are re-read from
  ``/track/{id}`` on demand and only kept in memory for ``PREVIEW_TTL``.
* Requests are throttled process-wide (Deezer allows ~50 requests / 5 s). Network errors,
  timeouts and quota errors degrade to null fields and are not cached.
* Deezer is not available in every country. From an unsupported one, search hides its results
  (``total`` > 0, empty ``data``) and tracks have no preview; that is treated as unavailable too.
"""
from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from difflib import SequenceMatcher
from pathlib import Path

from .data import first_artist, norm_artist, norm_title

log = logging.getLogger("resonate.media")

API = "https://api.deezer.com"
MAX_RPS = float(os.getenv("RESONATE_DEEZER_RPS", "8"))
TIMEOUT_S = 6
PREVIEW_TTL = 10 * 60
NEGATIVE_TTL = 7 * 24 * 3600
MIN_TITLE_SIM = 0.85
MIN_ARTIST_SIM = 0.8
_VERSION = re.compile(r"\b(live|remix|mix|acoustic|instrumental|karaoke|demo|edit|version|cover|remaster(?:ed)?|sped up|slowed)\b")
EMPTY = {"preview_url": None, "cover_small": None, "cover_medium": None, "cover_xl": None, "deezer_url": None}


class Unavailable(Exception):
    """Deezer could not be reached or refused the request (transient: not cached)."""


def _sim(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if a == b else SequenceMatcher(None, a, b).ratio()


def _query_text(s: str) -> str:
    """Readable search text: no brackets, "feat." parts, dash suffixes or quotes."""
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", s)
    s = re.split(r"\s(?:feat|ft|featuring)\b\.?|\s[-–—]\s", s, flags=re.I)[0]
    return " ".join(s.replace('"', " ").split())


class DeezerMedia:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self._db_lock = threading.Lock()
        self._rate_lock = threading.Lock()
        self._next_slot = 0.0
        self._cooldown_until = 0.0
        self._previews: dict[int, tuple[str | None, float]] = {}
        db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._conn() as c:
            c.execute(
                "CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, deezer_id INTEGER, cover_small TEXT,"
                " cover_medium TEXT, cover_xl TEXT, deezer_url TEXT, status TEXT NOT NULL, checked_at REAL NOT NULL)"
            )

    def _conn(self) -> sqlite3.Connection:
        return sqlite3.connect(self.db_path, timeout=10)

    # ---------------------------------------------------------------- http
    def _get(self, path: str, params: dict | None = None) -> dict:
        now = time.monotonic()
        if now < self._cooldown_until:
            raise Unavailable("cooling down after a quota error")
        with self._rate_lock:  # space requests evenly: at most MAX_RPS per second across all threads
            wait = self._next_slot - now
            self._next_slot = max(now, self._next_slot) + 1.0 / MAX_RPS
        if wait > 0:
            if wait > TIMEOUT_S:
                raise Unavailable("too many queued requests")
            time.sleep(wait)
        url = f"{API}{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
        req = urllib.request.Request(url, headers={"User-Agent": "resonate/1.0", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                data = json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise Unavailable(str(exc)) from exc
        err = data.get("error") if isinstance(data, dict) else None
        if err:
            if err.get("code") == 4:  # quota exceeded
                self._cooldown_until = time.monotonic() + 5
                raise Unavailable("quota exceeded")
            if err.get("code") == 800:  # no data (e.g. track removed)
                return {}
            raise Unavailable(str(err))
        return data

    # ---------------------------------------------------------------- matching
    def _best_match(self, title: str, artist: str) -> dict | None:
        want_t, want_a, want_first = norm_title(title), norm_artist(artist), first_artist(artist)
        q_title, q_artist = _query_text(title), _query_text(artist)
        queries = [f'artist:"{q_artist}" track:"{q_title}"', f"{q_artist} {q_title}"]
        for q in queries:
            data = self._get("/search", {"q": q, "limit": 15})
            if not data.get("data") and data.get("total", 0) > 0:
                # Deezer found matches but hides them: it isn't available in the server's country.
                # Transient from our side (deploy elsewhere / proxy), so don't cache a negative.
                raise Unavailable("Deezer hides search results in this region")
            best, best_score = None, 0.0
            for rank, cand in enumerate(data.get("data", [])):
                c_artist = (cand.get("artist") or {}).get("name", "")
                t_sim = max(_sim(norm_title(cand.get("title", "")), want_t), _sim(norm_title(cand.get("title_short", "")), want_t))
                a_sim = max(_sim(norm_artist(c_artist), want_a), _sim(first_artist(c_artist), want_first))
                if t_sim < MIN_TITLE_SIM or a_sim < MIN_ARTIST_SIM:
                    continue
                # Normalised titles drop "(Live ...)" etc., so prefer the plain recording unless that version was asked for.
                extra = _VERSION.findall(f"{cand.get('title', '')} {cand.get('title_version', '')}".lower())
                penalty = 0.1 * len(set(extra) - set(_VERSION.findall(title.lower())))
                score = t_sim + a_sim - penalty - rank * 0.01  # Deezer ranks by relevance/popularity: break ties with it
                if score > best_score:
                    best, best_score = cand, score
            if best is not None:
                return best
        return None

    # ---------------------------------------------------------------- public
    def lookup(self, title: str, artist: str, with_preview: bool = True) -> dict:
        """Media for a song. ``with_preview=False`` (covers only) never calls Deezer for an already-matched song."""
        # Version markers stay in the key: "Hello (Live)" and "Hello" are different recordings on Deezer.
        version = ",".join(sorted(set(_VERSION.findall(title.lower()))))
        key = f"{norm_artist(artist)}|{norm_title(title)}" + (f"|{version}" if version else "")
        with self._db_lock, self._conn() as c:
            row = c.execute(
                "SELECT deezer_id, cover_small, cover_medium, cover_xl, deezer_url, status, checked_at FROM media WHERE key=?",
                (key,),
            ).fetchone()
        try:
            if row and row[5] == "none" and time.time() - row[6] < NEGATIVE_TTL:
                return dict(EMPTY)
            if row and row[5] == "ok":
                if not with_preview:
                    cached = self._previews.get(row[0])
                    fresh = cached is not None and time.monotonic() - cached[1] < PREVIEW_TTL
                    return {"preview_url": cached[0] if fresh else None, "cover_small": row[1], "cover_medium": row[2],
                            "cover_xl": row[3], "deezer_url": row[4]}
                preview = self._preview(row[0])
                if preview is not False:  # False: Deezer no longer has the track, so match again below
                    return {"preview_url": preview, "cover_small": row[1], "cover_medium": row[2], "cover_xl": row[3],
                            "deezer_url": row[4]}
            hit = self._best_match(title, artist)
        except Unavailable as exc:
            log.info("Deezer unavailable for %r by %r: %s", title, artist, exc)
            if row and row[5] == "ok":
                return {"preview_url": None, "cover_small": row[1], "cover_medium": row[2], "cover_xl": row[3],
                        "deezer_url": row[4]}
            return dict(EMPTY)

        if hit is None:
            self._store(key, None, {}, "none")
            return dict(EMPTY)
        album = hit.get("album") or {}
        media = {
            "preview_url": hit.get("preview") or None,
            "cover_small": album.get("cover_small"),
            "cover_medium": album.get("cover_medium"),
            "cover_xl": album.get("cover_xl"),
            "deezer_url": hit.get("link"),
        }
        self._previews[int(hit["id"])] = (media["preview_url"], time.monotonic())
        self._store(key, int(hit["id"]), media, "ok")
        return media

    def _preview(self, deezer_id: int) -> str | None | bool:
        """Fresh preview URL (None if the track has none; False if the track is gone)."""
        cached = self._previews.get(deezer_id)
        if cached and time.monotonic() - cached[1] < PREVIEW_TTL:
            return cached[0]
        data = self._get(f"/track/{deezer_id}")
        if not data:
            with self._db_lock, self._conn() as c:
                c.execute("DELETE FROM media WHERE deezer_id=?", (deezer_id,))
            return False
        url = data.get("preview") or None
        self._previews[deezer_id] = (url, time.monotonic())
        if len(self._previews) > 5000:  # keep the in-memory cache bounded
            cutoff = time.monotonic() - PREVIEW_TTL
            self._previews = {k: v for k, v in self._previews.items() if v[1] >= cutoff}
        return url

    def _store(self, key: str, deezer_id: int | None, media: dict, status: str) -> None:
        with self._db_lock, self._conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO media VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (key, deezer_id, media.get("cover_small"), media.get("cover_medium"), media.get("cover_xl"),
                 media.get("deezer_url"), status, time.time()),
            )
