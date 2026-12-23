"""Download the data files that the live site is serving now.

python3 scripts/fetch_published.py --out web/public/data [--base URL]

The Site workflow uses this when no runner could fetch a new forecast, so that new site code
can still be published over the last good data. It reads our own public site. Standard library
only. Exit 0 written, 1 the live data cannot be used (nothing is written in that case).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path

BASE_URL = "https://chitintim.github.io/powder-atlas/data/"
USER_AGENT = "powder-atlas/0.1 (open-source site rebuild)"
MIN_RESORTS = 30
TRIES = 3
ID_RE = re.compile(r"^[a-z0-9-]+$")

# A getter returns the body of a URL, or None when the server says the file does not exist.
Getter = Callable[[str], "bytes | None"]


class PublishedDataError(Exception):
    """The live data is missing, incomplete or unreadable."""


def http_get(url: str, *, pause_s: float = 5.0) -> bytes | None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(1, TRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            error: Exception = e
        except OSError as e:  # URLError, timeouts, connection resets
            error = e
        if attempt < TRIES:
            time.sleep(pause_s)
    raise PublishedDataError(f"could not download {url}: {error}")


def _parse(body: bytes, name: str) -> dict:
    try:
        doc = json.loads(body)
    except ValueError as e:
        raise PublishedDataError(f"{name} is not valid JSON: {e}") from e
    if not isinstance(doc, dict):
        raise PublishedDataError(f"{name} is not a JSON object")
    return doc


def collect(get: Getter, base: str = BASE_URL) -> dict[str, bytes]:
    """All published files as {relative path: bytes}. Raises when the set cannot be used."""
    base = base.rstrip("/") + "/"
    files: dict[str, bytes] = {}

    def take(name: str, *, required: bool) -> dict | None:
        body = get(base + name)
        if body is None:
            if required:
                raise PublishedDataError(f"{name} is not on the live site")
            print(f"not published, skipped: {name}")
            return None
        doc = _parse(body, name)
        files[name] = body
        return doc

    index = take("index.json", required=True)
    try:
        ids = [r["id"] for r in index["resorts"]]
    except (KeyError, TypeError) as e:
        raise PublishedDataError(f"index.json has no resort list: {e!r}") from e
    bad = [i for i in ids if not isinstance(i, str) or not ID_RE.match(i)]
    if bad:
        raise PublishedDataError(f"index.json has unusable resort ids: {bad}")
    if len(set(ids)) < MIN_RESORTS:
        raise PublishedDataError(
            f"index.json lists {len(set(ids))} resorts; need {MIN_RESORTS} or more"
        )

    for rid in ids:
        take(f"resorts/{rid}.json", required=True)
        # Without its file, a resort page says that avalanche information could not be loaded.
        take(f"avalanche/{rid}.json", required=False)

    take("model.json", required=False)
    take("summary.json", required=False)
    probability = take("probability/index.json", required=False)
    if probability is not None:
        listed = probability.get("resorts")
        for rid in listed if isinstance(listed, dict) else {}:
            if ID_RE.match(rid):
                take(f"probability/{rid}.json", required=False)
    return files


def write(files: dict[str, bytes], out: Path) -> None:
    for name, body in files.items():
        path = out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)


def main(argv: list[str] | None = None, *, get: Getter = http_get) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--base", default=BASE_URL)
    args = ap.parse_args(argv)
    t0 = time.monotonic()
    try:
        files = collect(get, args.base)
    except PublishedDataError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    write(files, args.out)
    size = sum(len(b) for b in files.values())
    print(
        f"downloaded {len(files)} files, {size} bytes, in {time.monotonic() - t0:.1f} s, "
        f"into {args.out}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
