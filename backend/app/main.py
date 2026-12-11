from __future__ import annotations

import json
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field

from .engine import CACHE_DIR, engine
from .media import MediaService
from .prefetch import ENABLED as PREFETCH_ENABLED, Prefetcher

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(name)s  %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    engine.load()
    prefetcher = Prefetcher(engine, media) if PREFETCH_ENABLED else None
    if prefetcher:
        prefetcher.start()
    yield
    if prefetcher:
        prefetcher.stop()


app = FastAPI(title="Resonate API", version="1.0.0", lifespan=lifespan)

origins = os.getenv("RESONATE_CORS_ORIGINS", "*").split(",")
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])
# /clusters carries every song (several MB of JSON); gzip shrinks it ~6x.
app.add_middleware(GZipMiddleware, minimum_size=4096)


def _check(song_id: int) -> int:
    if not 0 <= song_id < engine.n:
        raise HTTPException(status_code=404, detail=f"Song {song_id} not found")
    return song_id


class MoodIn(BaseModel):
    query: str = Field(..., min_length=2, max_length=200)
    n: int = Field(12, ge=1, le=50)


@app.get("/health")
def health():
    return {"status": "ok", **engine.stats()}


@app.get("/search")
def search(q: str = "", limit: int = Query(8, ge=1, le=25)):
    return {"results": engine.search(q, limit)}


@app.get("/songs/{song_id}")
def song(song_id: int):
    return engine.song(_check(song_id))


@app.get("/recommend")
def recommend(song_id: int, w_lyrics: float = Query(0.6, ge=0, le=1), n: int = Query(10, ge=1, le=50)):
    return engine.recommend(_check(song_id), w_lyrics, n)


@app.post("/mood")
def mood(body: MoodIn):
    return engine.mood(body.query, body.n)


@app.get("/compare")
def compare(song_id: int, n: int = Query(10, ge=1, le=30)):
    return engine.compare(_check(song_id), n)


_clusters_json: bytes | None = None


media = MediaService(CACHE_DIR / "media.sqlite")


@app.get("/track/{song_id}/media")
def track_media(song_id: int, preview: bool = True, refresh: bool = False):
    """Album art + a 30 s preview (iTunes, then Deezer); all fields null when there is no confident match.

    ``preview=false`` is for displaying covers: it never waits long for the rate limiter and skips
    refreshing Deezer's expiring preview URLs. ``refresh=true`` re-matches a song whose preview failed.
    ``retry_after`` (seconds) is set when a provider was busy or unreachable: ask again after it.
    """
    s = engine.song(_check(song_id))
    return media.lookup(s["title"], s["artist"], with_preview=preview, refresh=refresh)


@app.get("/clusters")
def clusters():
    # The map payload never changes while the process runs, so serialise it once.
    global _clusters_json
    if _clusters_json is None:
        _clusters_json = json.dumps(engine.clusters(), separators=(",", ":")).encode()
    return Response(content=_clusters_json, media_type="application/json")
