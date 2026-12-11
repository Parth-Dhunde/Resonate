from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .engine import engine

logging.basicConfig(level=logging.INFO, format="%(levelname)s  %(name)s  %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    engine.load()
    yield


app = FastAPI(title="Resonate API", version="1.0.0", lifespan=lifespan)

origins = os.getenv("RESONATE_CORS_ORIGINS", "*").split(",")
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])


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


@app.get("/clusters")
def clusters():
    return engine.clusters()
