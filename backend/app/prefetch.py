"""Optional background job that slowly fills the media cache (RESONATE_PREFETCH=1; off by default).

Order: the Discover page's featured picks, the top results for common searches, then the songs
on the Universe map (most viewed first). Songs already in the cache are skipped for free.

It stays well inside the iTunes rate limit and out of users' way: it only sends a lookup when
the shared limiter is idle (so a visitor still gets the full burst), at most one song every
RESONATE_PREFETCH_INTERVAL seconds (default 9: about 7 songs and at most ~13 requests a minute),
and it backs off whenever a lookup comes back "busy".
"""
from __future__ import annotations

import logging
import os
import threading
import time
from collections.abc import Iterator

from .engine import Engine
from .media import MediaService

log = logging.getLogger("resonate.prefetch")

ENABLED = os.getenv("RESONATE_PREFETCH", "0").strip().lower() in {"1", "true", "yes", "on"}
INTERVAL_S = float(os.getenv("RESONATE_PREFETCH_INTERVAL", "9"))
SEARCH_TOP = 10

COMMON_SEARCHES = (
    "love", "heart", "night", "baby", "dance", "summer", "rain", "home", "fire", "dream",
    "the beatles", "queen", "abba", "elvis presley", "madonna", "michael jackson", "coldplay", "adele",
    "taylor swift", "eminem", "rihanna", "beyonce", "bob dylan", "elton john", "u2", "metallica",
    "nirvana", "radiohead", "oasis", "bon jovi", "prince", "whitney houston", "celine dion", "bruno mars",
    "ed sheeran", "katy perry", "lady gaga", "britney spears", "frank sinatra", "rolling stones",
    "pink floyd", "led zeppelin", "bruce springsteen", "johnny cash", "dolly parton", "david bowie",
    "fleetwood mac", "the killers", "linkin park", "green day",
)


class Prefetcher:
    def __init__(self, engine: Engine, media: MediaService, interval: float = INTERVAL_S) -> None:
        self.engine, self.media, self.interval = engine, media, interval
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="media-prefetch", daemon=True)
        self.looked_up = self.skipped = 0

    def start(self) -> None:
        log.info("media prefetch on: one song every %.0f s at most, only while the iTunes limiter is idle", self.interval)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=5)

    def _order(self) -> Iterator[int]:
        seen: set[int] = set()

        def fresh(ids) -> Iterator[int]:
            for i in ids:
                i = int(i)
                if i not in seen:
                    seen.add(i)
                    yield i

        yield from fresh(s["id"] for s in self.engine.search("", 25))  # featured picks
        for q in COMMON_SEARCHES:
            yield from fresh(s["id"] for s in self.engine.search(q, SEARCH_TOP))
        ids = self.engine.map_ids()
        yield from fresh(ids[(-self.engine._views[ids]).argsort(kind="stable")])

    def _run(self) -> None:
        started = time.monotonic()
        for i in self._order():
            if self._stop.is_set():
                return
            s = self.engine.song(i)
            if self.media.cached(s["title"], s["artist"]):
                self.skipped += 1
                continue
            while not self._stop.is_set():
                if not self.media.itunes.limiter.idle():  # a visitor is using the budget: wait
                    self._stop.wait(2)
                    continue
                m = self.media.lookup(s["title"], s["artist"], with_preview=False)
                if m["retry_after"] is None:
                    break
                self._stop.wait(max(m["retry_after"], self.interval))
            self.looked_up += 1
            if self.looked_up % 50 == 0:
                log.info("media prefetch: %d looked up, %d already cached (%.0f min)", self.looked_up, self.skipped,
                         (time.monotonic() - started) / 60)
            self._stop.wait(self.interval)
        log.info("media prefetch finished: %d looked up, %d already cached", self.looked_up, self.skipped)
