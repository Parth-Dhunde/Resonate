"""Album art and 30-second previews, from a chain of public, key-less providers.

Order: Apple's iTunes Search API in ``RESONATE_ITUNES_COUNTRY`` (default IN), then the US
storefront, then Deezer. Every provider's candidates must pass the same artist + title
similarity check, so a wrong song is never played; when nothing passes, all fields are null.

* Matches (covers, links and, for iTunes, the stable preview URL) are stored in SQLite, keyed by
  the normalised artist + title so they survive catalogue rebuilds. "No confident match" is
  stored for ``NEGATIVE_TTL`` (24 h). Deezer preview URLs are signed and expire, so those are
  re-read on demand and only kept in memory.
* iTunes allows roughly 20 requests a minute per IP. Requests go through one process-wide rate
  limiter (a small burst, then evenly spaced). A request that would wait longer than its budget
  is not sent: the response carries ``retry_after`` (seconds) and nothing is cached. HTTP 403 /
  429 puts iTunes into an exponential cool-down.
* Deezer is not available in every country. Where it hides its results, it is skipped for a few
  hours and treated as "no match" (that alone never blocks caching a negative).
"""
from __future__ import annotations

import json
import logging
import math
import os
import re
import sqlite3
import threading
import time
import unicodedata
from contextlib import contextmanager
import urllib.error
import urllib.parse
import urllib.request
from difflib import SequenceMatcher
from pathlib import Path

from .data import first_artist, norm_artist, norm_title

log = logging.getLogger("resonate.media")

ITUNES_API = "https://itunes.apple.com/search"
ITUNES_COUNTRY = os.getenv("RESONATE_ITUNES_COUNTRY", "IN").strip().upper() or "IN"
ITUNES_FALLBACK_COUNTRY = "US"
ITUNES_RPM = float(os.getenv("RESONATE_ITUNES_RPM", "20"))
ITUNES_BURST = int(os.getenv("RESONATE_ITUNES_BURST", "3"))
DEEZER_API = "https://api.deezer.com"
DEEZER_RPS = float(os.getenv("RESONATE_DEEZER_RPS", "8"))

TIMEOUT_S = 6
PREVIEW_TTL = 10 * 60  # Deezer's signed preview URLs
NEGATIVE_TTL = 24 * 3600
POSITIVE_TTL = 30 * 24 * 3600  # re-match now and then: stores move and re-release tracks
REFRESH_MIN_AGE = 3600  # ?refresh=true (a preview failed to load) re-matches at most hourly per song
DEEZER_BLOCK_S = 6 * 3600
MAX_WAIT_PLAY = 15.0  # seconds a request may queue for the rate limiter when someone pressed play
MAX_WAIT_COVER = 4.0  # ...and when it only decorates a card
MIN_TITLE_SIM = 0.85
MIN_ARTIST_SIM = 0.8
_VERSION = re.compile(r"\b(live|remix|mix|acoustic|instrumental|karaoke|demo|edit|version|cover|remaster(?:ed)?|sped up|slowed)\b")
FIELDS = ("preview_url", "cover_small", "cover_medium", "cover_xl", "deezer_url", "apple_music_url", "source", "retry_after")
EMPTY = dict.fromkeys(FIELDS)


class Unavailable(Exception):
    """A provider could not be reached or refused the request (transient: never cached)."""

    def __init__(self, msg: str, retry_after: float | None = None) -> None:
        super().__init__(msg)
        self.retry_after = retry_after


class Skip(Exception):
    """A provider can't serve this deployment (e.g. region-blocked): treated as no match."""


def _sim(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if a == b else SequenceMatcher(None, a, b).ratio()


def _query_text(s: str) -> str:
    """Readable search text: no brackets, "feat." parts, dash suffixes or quotes."""
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", s)
    s = re.split(r"\s(?:feat|ft|featuring)\b\.?|\s[-–—]\s", s, flags=re.I)[0]
    return " ".join(s.replace('"', " ").split())


def _versions(s: str) -> set[str]:
    return set(_VERSION.findall(s.lower()))


_ARTIST_SPLIT = re.compile(r"\s*(?:&|,|\+|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bwith\b|\bx\b)\s*", re.I)
ALIAS_MIN_TITLE_SIM = 0.95
ALIAS_MIN_CHARS = 5
_ENSEMBLE_WORDS = {"worship", "band", "cast", "choir", "orchestra", "ensemble", "collective", "united", "music", "live",
                   "group", "trio", "quartet", "project", "crew", "and", "the", "his", "her", "friends", "singers"}
MEDLEY_MIN_ARTIST_SIM = 0.95


def _tokens(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("&", " and ")
    return re.findall(r"[a-z0-9]+", s)


def _artist_alias(store_artist: str, catalogue_artist: str) -> bool:
    """The two names differ only by a whole-word suffix, e.g. "Hillsong" / "Hillsong Worship",
    "Israel Houghton" / "Israel & New Breed" (lead artist "Israel"), "Utada Hikaru" / "Utada".

    The store may shorten a name freely. If the store's name is the longer one, the extra words must
    be ensemble words ("Worship", "Band", "Cast"...), so "Prince" never becomes "Prince Royce". Only used
    with a near-exact title, and the shorter name needs ALIAS_MIN_CHARS letters.
    """
    stores = {" ".join(_tokens(store_artist)), " ".join(_tokens(_ARTIST_SPLIT.split(store_artist)[0]))}
    cats = {" ".join(_tokens(catalogue_artist)), " ".join(_tokens(_ARTIST_SPLIT.split(catalogue_artist)[0]))}
    for st in stores:
        for ct in cats:
            if not st or not ct or st == ct:
                continue
            short, long_ = sorted((st, ct), key=len)
            if len(short.replace(" ", "")) < ALIAS_MIN_CHARS or not long_.startswith(short + " "):
                continue
            extra = long_[len(short) + 1:].split()
            if long_ == ct or all(w in _ENSEMBLE_WORDS for w in extra):
                return True
    return False


def _score(title: str, artist: str, c_titles: list[str], c_artist: str, c_version_text: str, rank: int) -> tuple[float | None, float, float]:
    """(score or None if the candidate fails the confidence check, title similarity, artist similarity)."""
    want_t, want_a, want_first = norm_title(title), norm_artist(artist), first_artist(artist)
    t_sim = max((_sim(norm_title(t), want_t) for t in c_titles if t), default=0.0)
    a_sim = max(_sim(norm_artist(c_artist), want_a), _sim(first_artist(c_artist), want_first))
    if t_sim < MIN_TITLE_SIM and a_sim >= MEDLEY_MIN_ARTIST_SIM:
        # Medleys / double A-sides are listed as "Mary's Boy Child / Oh My Lord": match a part, same artist only.
        parts = [p for t in c_titles if t and " / " in t for p in t.split(" / ")]
        t_sim = max([t_sim, *(_sim(norm_title(p), want_t) for p in parts)])
    if a_sim < MIN_ARTIST_SIM and t_sim >= ALIAS_MIN_TITLE_SIM and _artist_alias(c_artist, artist):
        a_sim = MIN_ARTIST_SIM  # just enough to pass: a true artist match still ranks above an alias
    if t_sim < MIN_TITLE_SIM or a_sim < MIN_ARTIST_SIM:
        return None, t_sim, a_sim
    # Normalised titles drop "(Live ...)" etc., so prefer the plain recording unless that version was asked for.
    penalty = 0.1 * len(_versions(c_version_text) - _versions(title))
    return t_sim + a_sim - penalty - rank * 0.01, t_sim, a_sim  # providers rank by relevance: break ties with it


class Trace:
    """Why a lookup found nothing: per provider, how many results came back and the closest rejected one."""

    def __init__(self) -> None:
        self.steps: list[dict] = []

    def add(self, provider: str, results: int, closest: tuple[float, float, str] | None) -> None:
        self.steps.append({"provider": provider, "results": results, "closest": closest})

    @property
    def reason(self) -> str:
        return "low_similarity" if any(s["results"] for s in self.steps) else "no_result"

    @property
    def note(self) -> str:
        parts = []
        for s in self.steps:
            c = s["closest"]
            parts.append(f"{s['provider']}: {s['results']} results" + (f", closest {c[2]!r} (title {c[0]:.2f}, artist {c[1]:.2f})" if c else ""))
        return "; ".join(parts)


def _closest(best: tuple[float, float, str] | None, t: float, a: float, label: str) -> tuple[float, float, str]:
    return (t, a, label) if best is None or t + a > best[0] + best[1] else best


class RateLimiter:
    """GCRA: ``burst`` requests at once, then one every ``60 / per_minute`` seconds, process-wide.

    ``acquire`` reserves a slot only if it starts within ``max_wait``; otherwise it raises
    Unavailable with the wait, so a caller can come back later instead of holding a thread.
    """

    def __init__(self, per_minute: float, burst: int) -> None:
        self.interval = 60.0 / max(per_minute, 0.1)
        self.tolerance = self.interval * max(burst - 1, 0)
        self._tat = 0.0  # theoretical arrival time of the next request
        self._cooldown_until = 0.0
        self._strikes = 0
        self._lock = threading.Lock()

    def acquire(self, max_wait: float) -> None:
        with self._lock:
            now = time.monotonic()
            if now < self._cooldown_until:
                raise Unavailable("cooling down after a rate-limit response", self._cooldown_until - now)
            tat = max(self._tat, now)
            wait = max(0.0, tat - self.tolerance - now)
            if wait > max_wait:
                raise Unavailable("rate limit queue is full", wait)
            self._tat = tat + self.interval
        if wait > 0:
            time.sleep(wait)

    def idle(self) -> bool:
        """No backlog and no cool-down: a full burst is available (background work only goes then)."""
        with self._lock:
            now = time.monotonic()
            return now >= self._cooldown_until and self._tat <= now

    def penalise(self, retry_after: float | None = None) -> float:
        """Back off after a 403/429: 30 s, 60 s, 120 s ... up to 10 min (or the server's Retry-After)."""
        with self._lock:
            self._strikes += 1
            delay = retry_after or min(600.0, 30.0 * 2 ** (self._strikes - 1))
            self._cooldown_until = time.monotonic() + delay
            return delay

    def ok(self) -> None:
        self._strikes = 0


def _http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "resonate/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        return json.loads(r.read().decode("utf-8"))


class ITunes:
    name = "itunes"

    def __init__(self) -> None:
        self.limiter = RateLimiter(ITUNES_RPM, ITUNES_BURST)

    def search(self, term: str, country: str, max_wait: float) -> list[dict]:
        self.limiter.acquire(max_wait)
        url = f"{ITUNES_API}?" + urllib.parse.urlencode({"term": term, "entity": "song", "limit": 5, "country": country})
        try:
            data = _http_json(url)
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 429):
                ra = exc.headers.get("Retry-After") if exc.headers else None
                delay = self.limiter.penalise(float(ra) if ra and ra.isdigit() else None)
                log.warning("iTunes rate limit (HTTP %s): backing off for %.0f s", exc.code, delay)
                raise Unavailable(f"HTTP {exc.code}", delay) from exc
            raise Unavailable(f"HTTP {exc.code}", 30) from exc
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise Unavailable(str(exc), 30) from exc
        self.limiter.ok()
        return [r for r in data.get("results", []) if r.get("kind") == "song"]

    def match(self, title: str, artist: str, country: str, max_wait: float, trace: Trace | None = None) -> dict | None:
        term = f"{_query_text(artist)} {_query_text(title)}"
        best, best_score, closest = None, -math.inf, None
        results = self.search(term, country, max_wait)
        for rank, c in enumerate(results):
            score, t_sim, a_sim = _score(title, artist, [c.get("trackName", ""), c.get("trackCensoredName", "")],
                                         c.get("artistName", ""), c.get("trackName", ""), rank)
            closest = _closest(closest, t_sim, a_sim, f"{c.get('trackName', '')} — {c.get('artistName', '')}")
            if score is None:
                continue
            score += 0.05 if c.get("previewUrl") else 0.0
            if score > best_score:
                best, best_score = c, score
        if best is None:
            if trace is not None:
                trace.add(f"itunes-{country.lower()}", len(results), closest)
            return None
        art = best.get("artworkUrl100") or None
        return {
            "source": "itunes",
            "ext_id": best.get("trackId"),
            "preview_url": best.get("previewUrl") or None,
            "cover_small": art,
            "cover_medium": art.replace("100x100", "300x300") if art else None,
            "cover_xl": art.replace("100x100", "1000x1000") if art else None,
            "link": best.get("trackViewUrl") or None,
        }


class Deezer:
    name = "deezer"

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._next_slot = 0.0
        self._cooldown_until = 0.0
        self._blocked_until = 0.0
        self._previews: dict[int, tuple[str | None, float]] = {}

    def _get(self, path: str, params: dict | None = None) -> dict:
        now = time.monotonic()
        if now < self._blocked_until:
            raise Skip("Deezer is not available in this region")
        if now < self._cooldown_until:
            raise Unavailable("Deezer cooling down after a quota error", self._cooldown_until - now)
        with self._lock:  # at most DEEZER_RPS per second across all threads
            wait = self._next_slot - now
            self._next_slot = max(now, self._next_slot) + 1.0 / DEEZER_RPS
        if wait > 0:
            if wait > TIMEOUT_S:
                raise Unavailable("too many queued Deezer requests", wait)
            time.sleep(wait)
        url = f"{DEEZER_API}{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
        try:
            data = _http_json(url)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise Unavailable(str(exc), 30) from exc
        err = data.get("error") if isinstance(data, dict) else None
        if err:
            if err.get("code") == 4:  # quota exceeded
                self._cooldown_until = time.monotonic() + 5
                raise Unavailable("Deezer quota exceeded", 5)
            if err.get("code") == 800:  # no data (e.g. track removed)
                return {}
            raise Unavailable(str(err), 30)
        return data

    def match(self, title: str, artist: str, trace: Trace | None = None) -> dict | None:
        q_title, q_artist = _query_text(title), _query_text(artist)
        n_results, closest = 0, None
        for q in (f'artist:"{q_artist}" track:"{q_title}"', f"{q_artist} {q_title}"):
            data = self._get("/search", {"q": q, "limit": 15})
            if not data.get("data") and data.get("total", 0) > 0:
                # Deezer found matches but hides them: it isn't available in the server's country.
                self._blocked_until = time.monotonic() + DEEZER_BLOCK_S
                log.info("Deezer hides results in this region; skipping it for %d h", DEEZER_BLOCK_S // 3600)
                raise Skip("Deezer is not available in this region")
            best, best_score = None, -math.inf
            n_results += len(data.get("data", []))
            for rank, c in enumerate(data.get("data", [])):
                c_artist = (c.get("artist") or {}).get("name", "")
                score, t_sim, a_sim = _score(title, artist, [c.get("title", ""), c.get("title_short", "")], c_artist,
                                             f"{c.get('title', '')} {c.get('title_version', '')}", rank)
                closest = _closest(closest, t_sim, a_sim, f"{c.get('title', '')} — {c_artist}")
                if score is not None and score > best_score:
                    best, best_score = c, score
            if best is not None:
                album = best.get("album") or {}
                self._previews[int(best["id"])] = (best.get("preview") or None, time.monotonic())
                return {
                    "source": "deezer",
                    "ext_id": int(best["id"]),
                    "preview_url": best.get("preview") or None,
                    "cover_small": album.get("cover_small"),
                    "cover_medium": album.get("cover_medium"),
                    "cover_xl": album.get("cover_xl"),
                    "link": best.get("link"),
                }
        if trace is not None:
            trace.add("deezer", n_results, closest)
        return None

    def preview(self, deezer_id: int) -> str | None | bool:
        """Fresh preview URL (None if the track has none; False if the track is gone)."""
        cached = self._previews.get(deezer_id)
        if cached and time.monotonic() - cached[1] < PREVIEW_TTL:
            return cached[0]
        data = self._get(f"/track/{deezer_id}")
        if not data:
            return False
        url = data.get("preview") or None
        self._previews[deezer_id] = (url, time.monotonic())
        if len(self._previews) > 5000:  # keep the in-memory cache bounded
            cutoff = time.monotonic() - PREVIEW_TTL
            self._previews = {k: v for k, v in self._previews.items() if v[1] >= cutoff}
        return url

    def cached_preview(self, deezer_id: int) -> str | None:
        cached = self._previews.get(deezer_id)
        return cached[0] if cached and time.monotonic() - cached[1] < PREVIEW_TTL else None


def _response(hit: dict, preview_url: str | None) -> dict:
    return {
        "preview_url": preview_url,
        "cover_small": hit.get("cover_small"),
        "cover_medium": hit.get("cover_medium"),
        "cover_xl": hit.get("cover_xl"),
        "deezer_url": hit.get("link") if hit["source"] == "deezer" else None,
        "apple_music_url": hit.get("link") if hit["source"] == "itunes" else None,
        "source": hit["source"],
        "retry_after": None,
    }


def _retry(seconds: float | None) -> dict:
    return {**EMPTY, "retry_after": max(1, math.ceil(seconds or 30))}


class MediaService:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.itunes = ITunes()
        self.deezer = Deezer()
        self._db_lock = threading.Lock()
        self._inflight: dict[str, threading.Event] = {}
        self._inflight_lock = threading.Lock()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._db() as c:
            c.execute(
                "CREATE TABLE IF NOT EXISTS media_v2 (key TEXT PRIMARY KEY, source TEXT, ext_id INTEGER, preview_url TEXT,"
                " cover_small TEXT, cover_medium TEXT, cover_xl TEXT, link TEXT, status TEXT NOT NULL, checked_at REAL NOT NULL,"
                " reason TEXT, note TEXT)"
            )
            cols = {r[1] for r in c.execute("PRAGMA table_info(media_v2)")}
            for col in ("reason", "note"):  # tables created before misses were explained
                if col not in cols:
                    c.execute(f"ALTER TABLE media_v2 ADD COLUMN {col} TEXT")

    @contextmanager
    def _db(self):
        """A short-lived connection: committed on success, always closed (``with connect()`` alone doesn't close)."""
        with self._db_lock:
            c = sqlite3.connect(self.db_path, timeout=10)
            try:
                with c:
                    yield c
            finally:
                c.close()

    @staticmethod
    def key(title: str, artist: str) -> str:
        # Version markers stay in the key: "Hello (Live)" and "Hello" are different recordings.
        version = ",".join(sorted(_versions(title)))
        return f"{norm_artist(artist)}|{norm_title(title)}" + (f"|{version}" if version else "")

    def _row(self, key: str) -> dict | None:
        with self._db() as c:
            c.row_factory = sqlite3.Row
            row = c.execute("SELECT * FROM media_v2 WHERE key=?", (key,)).fetchone()
        return dict(row) if row else None

    def cached(self, title: str, artist: str) -> bool:
        """True if a lookup would be answered from SQLite without calling a provider."""
        row = self._row(self.key(title, artist))
        if not row:
            return False
        age = time.time() - row["checked_at"]
        return age < (NEGATIVE_TTL if row["status"] == "none" else POSITIVE_TTL)

    def explain(self, title: str, artist: str) -> dict | None:
        """The cached row for a song (including ``reason`` / ``note`` for a miss), for diagnostics."""
        return self._row(self.key(title, artist))

    def _store(self, key: str, hit: dict | None, trace: Trace | None = None) -> None:
        h = hit or {}
        with self._db() as c:
            c.execute(
                "INSERT OR REPLACE INTO media_v2 (key, source, ext_id, preview_url, cover_small, cover_medium, cover_xl, link,"
                " status, checked_at, reason, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (key, h.get("source"), h.get("ext_id"),
                 h.get("preview_url") if h.get("source") == "itunes" else None,  # Deezer's are signed: never stored
                 h.get("cover_small"), h.get("cover_medium"), h.get("cover_xl"), h.get("link"),
                 "ok" if hit else "none", time.time(),
                 None if hit else (trace.reason if trace else "no_result"), None if hit else (trace.note if trace else None)),
            )

    # ---------------------------------------------------------------- public
    def lookup(self, title: str, artist: str, with_preview: bool = True, refresh: bool = False) -> dict:
        """Media for a song.

        ``with_preview=False`` (covers) never calls a provider for a matched song; a Deezer match then
        has ``preview_url`` null unless one is cached. ``refresh=True`` (a preview failed to load)
        re-matches the song if its cached match is more than an hour old.
        """
        key = self.key(title, artist)
        with self._inflight_lock:  # one provider lookup per song at a time; others wait for its result
            ev = self._inflight.get(key)
            mine = ev is None
            if mine:
                ev = self._inflight[key] = threading.Event()
        if not mine:
            ev.wait(MAX_WAIT_PLAY + 2 * TIMEOUT_S)
            refresh = False  # the lookup that just finished is fresh
        try:
            return self._lookup(key, title, artist, with_preview, refresh)
        finally:
            if mine:
                with self._inflight_lock:
                    self._inflight.pop(key, None)
                ev.set()

    def _lookup(self, key: str, title: str, artist: str, with_preview: bool, refresh: bool) -> dict:
        row = self._row(key)
        age = time.time() - row["checked_at"] if row else math.inf
        if row and row["status"] == "none" and age < NEGATIVE_TTL:
            return dict(EMPTY)
        stale = age > POSITIVE_TTL or (refresh and age > REFRESH_MIN_AGE)
        if row and row["status"] == "ok" and not stale:
            hit = row
            if row["source"] == "itunes":
                return _response(hit, row["preview_url"])
            if not with_preview:
                return _response(hit, self.deezer.cached_preview(row["ext_id"]))
            try:
                preview = self.deezer.preview(row["ext_id"])
            except (Unavailable, Skip) as exc:
                log.info("Deezer preview unavailable for %r by %r: %s", title, artist, exc)
                return _response(hit, None)
            if preview is not False:  # False: Deezer no longer has the track, so match again below
                return _response(hit, preview)

        trace = Trace()
        hit, transient = self._match(title, artist, MAX_WAIT_PLAY if with_preview else MAX_WAIT_COVER, trace)
        if hit is not None:
            self._store(key, hit)
            return _response(hit, hit["preview_url"])
        if transient is not None:
            if row and row["status"] == "ok":  # keep serving the old match until we can check again
                return _response(row, row["preview_url"] if row["source"] == "itunes" else None)
            return _retry(transient)
        self._store(key, None, trace)
        return dict(EMPTY)

    def _match(self, title: str, artist: str, max_wait: float, trace: Trace | None = None) -> tuple[dict | None, float | None]:
        """(best hit, None) or (None, None) for a confident "no match"; (None, retry_after) if iTunes failed."""
        fallback: dict | None = None  # a match without a preview: used for covers if nothing better turns up
        transient: float | None = None
        countries = [ITUNES_COUNTRY] + ([ITUNES_FALLBACK_COUNTRY] if ITUNES_COUNTRY != ITUNES_FALLBACK_COUNTRY else [])
        for country in countries:
            try:
                hit = self.itunes.match(title, artist, country, max_wait, trace)
            except Unavailable as exc:
                log.info("iTunes (%s) unavailable for %r by %r: %s", country, title, artist, exc)
                transient = exc.retry_after or 30
                break  # same host and rate limit for every storefront
            if hit and hit["preview_url"]:
                return hit, None
            fallback = fallback or hit
        try:
            hit = self.deezer.match(title, artist, trace)
            if hit and (hit["preview_url"] or not fallback):
                return hit, None
        except Skip:
            if trace is not None:
                trace.add("deezer (not available in this region)", 0, None)
        except Unavailable as exc:
            log.info("Deezer unavailable for %r by %r: %s", title, artist, exc)
            if fallback is None and transient is None:
                transient = exc.retry_after
        if fallback is not None:
            return fallback, None
        return None, transient
