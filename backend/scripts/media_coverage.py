"""Measure artwork / preview coverage on a random sample of the catalogue.

Runs each sampled song through the same provider chain as GET /track/{id}/media (iTunes in
RESONATE_ITUNES_COUNTRY, then iTunes US, then Deezer), at the same rate limit, reading and
filling the same SQLite cache. Songs already cached cost nothing, so a rerun is fast.

    cd backend
    python -m scripts.media_coverage                  # 500 songs, seed 42
    python -m scripts.media_coverage --n 200 --seed 7
    python -m scripts.media_coverage --recheck-misses # re-ask providers for cached misses (after a matcher change)

Writes the misses (with a reason) to cache/media_coverage_misses.csv and a summary to
cache/media_coverage_summary.json. Run it while the API is stopped, or the two processes
will share Apple's ~20 requests/minute between them without coordinating.
"""
from __future__ import annotations

import argparse
import csv
import json
import logging
import math
import random
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.engine import CACHE_DIR, engine  # noqa: E402
from app.media import ITUNES_RPM, MediaService  # noqa: E402

MAX_RETRIES = 4  # per song, when the chain answers "busy" (retry_after)


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson score interval for a proportion (well-behaved near 0% and 100%)."""
    if n == 0:
        return 0.0, 0.0
    p = k / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, centre - half), min(1.0, centre + half)


def fetch_head(url: str, n: int = 16) -> bytes | None:
    """First bytes of a URL (a Range request), or None if it can't be loaded."""
    req = urllib.request.Request(url, headers={"User-Agent": "resonate/1.0", "Range": f"bytes=0-{n - 1}"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.read(n) if r.status in (200, 206) else None
    except Exception:  # noqa: BLE001 - any failure means "not loadable"
        return None


def is_audio(head: bytes | None) -> bool:
    # MP4/M4A ("....ftyp"), MP3 with an ID3 tag, or a bare MPEG audio frame.
    return bool(head) and (head[4:8] == b"ftyp" or head[:3] == b"ID3" or (head[0] == 0xFF and head[1] & 0xE0 == 0xE0))


def provider_of(m: dict) -> str | None:
    if m["source"] == "itunes":
        url = m.get("apple_music_url") or ""
        parts = url.split("/")
        cc = parts[3] if len(parts) > 3 and len(parts[3]) == 2 else "?"
        return f"iTunes {cc.upper()}"
    return "Deezer" if m["source"] == "deezer" else None


class Progress:
    def __init__(self, total: int, to_fetch: int) -> None:
        self.total, self.to_fetch = total, to_fetch
        self.done = self.fetched = 0
        self.fetch_time = 0.0
        self.start = time.monotonic()
        self.tty = sys.stderr.isatty()
        self._last = 0.0

    def step(self, fetched: bool, took: float, stats: str) -> None:
        self.done += 1
        if fetched:
            self.fetched += 1
            self.fetch_time += took
        now = time.monotonic()
        if not self.tty and now - self._last < 15 and self.done < self.total:
            return  # in a log file, a line every 15 s is plenty
        self._last = now
        left = max(self.to_fetch - self.fetched, 0)
        per = self.fetch_time / self.fetched if self.fetched else 60.0 / ITUNES_RPM * 1.3
        eta = left * per
        width = 28
        fill = round(width * self.done / self.total)
        line = (f"[{'#' * fill}{'.' * (width - fill)}] {self.done}/{self.total} {100 * self.done / self.total:5.1f}%  "
                f"{stats}  elapsed {fmt(now - self.start)}  ETA {fmt(eta)}")
        sys.stderr.write(("\r" + line + "   ") if self.tty else (line + "\n"))
        sys.stderr.flush()

    def close(self) -> None:
        if self.tty:
            sys.stderr.write("\n")


def fmt(s: float) -> str:
    s = int(s)
    return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=500, help="sample size (default 500)")
    ap.add_argument("--seed", type=int, default=42, help="random seed for the sample (default 42)")
    ap.add_argument("--db", type=Path, default=CACHE_DIR / "media.sqlite", help="media cache (default: the API's)")
    ap.add_argument("--out", type=Path, default=CACHE_DIR / "media_coverage_misses.csv")
    ap.add_argument("--recheck-misses", action="store_true", help="drop cached misses for the sample and ask the providers again")
    ap.add_argument("--no-verify", action="store_true", help="don't download the first bytes of each cover / preview")
    args = ap.parse_args()

    logging.basicConfig(level=logging.WARNING, format="%(levelname)s  %(name)s  %(message)s")
    engine.load()
    svc = MediaService(args.db)
    rng = random.Random(args.seed)
    ids = sorted(rng.sample(range(engine.n), min(args.n, engine.n)))
    songs = [engine.song(i) for i in ids]

    if args.recheck_misses:
        dropped = 0
        with svc._db() as c:
            for s in songs:
                dropped += c.execute("DELETE FROM media_v2 WHERE key=? AND status='none'", (svc.key(s["title"], s["artist"]),)).rowcount
        print(f"dropped {dropped} cached misses from the sample", file=sys.stderr)

    to_fetch = sum(not svc.cached(s["title"], s["artist"]) for s in songs)
    print(f"{len(songs)} songs sampled (seed {args.seed}) from {engine.n:,}; {len(songs) - to_fetch} already cached, "
          f"{to_fetch} to look up at ~{ITUNES_RPM:.0f} iTunes requests/min", file=sys.stderr)

    rows: list[dict] = []
    progress = Progress(len(songs), to_fetch)
    covers = previews = 0
    for s in songs:
        fetched = not svc.cached(s["title"], s["artist"])
        t0 = time.monotonic()
        m = None
        for _ in range(MAX_RETRIES + 1):
            m = svc.lookup(s["title"], s["artist"], with_preview=True)
            if m["retry_after"] is None:
                break
            time.sleep(min(m["retry_after"], 120))
        took = time.monotonic() - t0

        has_cover = bool(m["cover_small"])
        has_preview = bool(m["preview_url"])
        if not args.no_verify:
            has_cover = has_cover and fetch_head(m["cover_medium"] or m["cover_small"]) is not None
            has_preview = has_preview and is_audio(fetch_head(m["preview_url"]))
        if m["retry_after"] is not None:
            reason, detail = "error", f"provider busy or unreachable after {MAX_RETRIES} retries"
        elif m["source"] is None:
            row = svc.explain(s["title"], s["artist"]) or {}
            reason, detail = row.get("reason") or "no_result", row.get("note") or ""
        elif not m["preview_url"]:
            reason, detail = "no_preview", f"matched on {provider_of(m)} without a preview"
        elif not has_preview or not has_cover:
            reason, detail = "load_failed", ("preview" if not has_preview else "cover") + " URL did not load"
        else:
            reason, detail = None, ""
        covers += has_cover
        previews += has_preview
        rows.append({"id": s["id"], "title": s["title"], "artist": s["artist"], "provider": provider_of(m),
                     "cover": has_cover, "preview": has_preview, "reason": reason, "detail": detail})
        progress.step(fetched, took, f"cover {covers}  preview {previews}")
    progress.close()

    n = len(rows)
    by_provider = Counter(r["provider"] for r in rows if r["provider"])
    reasons = Counter(r["reason"] for r in rows if r["reason"])
    summary = {
        "sample": n,
        "seed": args.seed,
        "catalogue": engine.n,
        "cover": {"n": covers, "pct": 100 * covers / n, "ci95": [100 * x for x in wilson(covers, n)]},
        "preview": {"n": previews, "pct": 100 * previews / n, "ci95": [100 * x for x in wilson(previews, n)]},
        "providers": {
            p: {
                "matched": by_provider[p],
                "cover": sum(1 for r in rows if r["provider"] == p and r["cover"]),
                "preview": sum(1 for r in rows if r["provider"] == p and r["preview"]),
            }
            for p in sorted(by_provider)
        },
        "misses": dict(reasons),
    }

    print(f"\nCoverage on {n} random songs (seed {args.seed}) of {engine.n:,}:")
    for k, label in (("cover", "cover"), ("preview", "playable preview")):
        lo, hi = summary[k]["ci95"]
        print(f"  {label:<17} {summary[k]['n']:>4}/{n}  {summary[k]['pct']:5.1f}%   95% CI {lo:.1f} to {hi:.1f}%")
    print("  by provider:")
    for p, v in summary["providers"].items():
        print(f"    {p:<10} matched {v['matched']:>4} ({100 * v['matched'] / n:4.1f}%)   cover {v['cover']:>4}   preview {v['preview']:>4}")
    print("  misses:", ", ".join(f"{k} {v}" for k, v in reasons.most_common()) or "none")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["id", "title", "artist", "reason", "provider", "cover", "preview", "detail"])
        w.writeheader()
        w.writerows(r for r in rows if r["reason"])
    summary_path = args.out.with_name("media_coverage_summary.json")
    summary_path.write_text(json.dumps(summary, indent=2))
    print(f"\nmisses: {args.out}\nsummary: {summary_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
