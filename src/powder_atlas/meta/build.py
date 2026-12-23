"""Build web/public/meta/resorts.json: facts from marked runs and links to official pages.

    uv run python -m powder_atlas.meta

No network. Inputs: registry/resorts.json, registry/links.json and web/public/terrain/*.json.
The output is deterministic: the same inputs give the same bytes (no clock is read).

Facts describe the runs and lifts mapped on OpenStreetMap, never off-piste ground, ski area size
or what is open. Run figures use downhill runs only (ski touring routes are left out).
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, TypeAdapter

from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Resort

ROOT = Path(__file__).resolve().parents[3]
LINKS_PATH = ROOT / "registry" / "links.json"
TERRAIN_DIR = ROOT / "web" / "public" / "terrain"
OUT_PATH = ROOT / "web" / "public" / "meta" / "resorts.json"
SCHEMA_VERSION = 1
MAX_BYTES = 60_000
ATTRIBUTION = (
    "Resort facts are counted from marked runs and lifts on OpenStreetMap, via OpenSkiMap "
    "(© OpenStreetMap contributors, ODbL)."
)

DIRECTIONS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
DIRECTION_WORDS = dict(
    zip(
        DIRECTIONS,
        (
            "north",
            "north-east",
            "east",
            "south-east",
            "south",
            "south-west",
            "west",
            "north-west",
        ),
        strict=True,
    )
)
DIFFICULTY_GROUPS = {
    "novice": "easy",
    "easy": "easy",
    "intermediate": "intermediate",
    "advanced": "advanced",
    "expert": "expert",
    "extreme": "expert",
    "freeride": "expert",
}
LIFT_GROUPS = {
    "gondola": "gondola",
    "cable_car": "gondola",
    "mixed_lift": "gondola",
    "chair_lift": "chairlift",
    "drag_lift": "drag",
    "platter": "drag",
    "t-bar": "drag",
    "j-bar": "drag",
    "rope_tow": "drag",
}
# Fewer mapped downhill runs than this and the page says the map data is thin.
SPARSE_RUNS = 10


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Lifts(_Strict):
    total: int = Field(ge=0)
    gondola: int = Field(ge=0)
    chairlift: int = Field(ge=0)
    drag: int = Field(ge=0)
    other: int = Field(ge=0)


class Runs(_Strict):
    count: int = Field(ge=0)
    length_km: float = Field(ge=0)
    longest_km: float | None
    longest_name: str | None


class Difficulty(_Strict):
    easy: float = Field(ge=0, le=1)
    intermediate: float = Field(ge=0, le=1)
    advanced: float = Field(ge=0, le=1)
    expert: float = Field(ge=0, le=1)


class Facts(_Strict):
    base_m: int
    top_m: int
    vertical_m: int = Field(ge=0)
    lifts: Lifts
    runs: Runs
    difficulty_share: Difficulty | None
    facing_share: dict[Literal["N", "NE", "E", "SE", "S", "SW", "W", "NW"], float] | None
    facing_text: str | None
    high_share: float | None = Field(ge=0, le=1)
    coverage: Literal["good", "sparse"]


Kind = Literal["official", "snow_report", "lifts", "webcams", "piste_map"]


class SourceLink(_Strict):
    kind: Kind
    url: str
    label: str = Field(min_length=1)
    lang: Literal["en", "fr", "ja"]
    checked: Literal["ok", "blocked"]
    checked_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class LinksFile(_Strict):
    schema_version: Literal[1]
    resorts: dict[str, list[SourceLink]]


class Link(_Strict):
    kind: Kind
    url: str
    label: str = Field(min_length=1)
    lang: Literal["en", "fr", "ja"]
    # True when the site refused our check script; the address is on the resort's own domain.
    blocked: bool = False


class ResortMeta(_Strict):
    facts: Facts
    links: list[Link]


class MetaFile(_Strict):
    schema_version: Literal[1]
    generated_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    links_checked_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    attribution: str
    resorts: dict[str, ResortMeta]


def facing_sentence(shares: dict[str, float]) -> str:
    """One plain sentence about which way the marked runs face, weighted by length."""
    ranked = sorted(DIRECTIONS, key=lambda d: (-shares.get(d, 0.0), DIRECTIONS.index(d)))
    first, second = (DIRECTION_WORDS[d] for d in ranked[:2])
    if shares.get(ranked[0], 0.0) >= 0.5:
        return f"Most marked runs face {first}."
    if shares.get(ranked[0], 0.0) + shares.get(ranked[1], 0.0) >= 0.5:
        return f"Most marked runs face {first} and {second}."
    return f"Marked runs face many ways, most often {first} and {second}."


def _share_above(run: dict[str, Any], level_m: float) -> float:
    """Part of a run above a height, taking its drop as even from top to bottom."""
    low, high = run["elev_min_m"], run["elev_max_m"]
    if high <= low:
        return 1.0 if low > level_m else 0.0
    return min(1.0, max(0.0, (high - level_m) / (high - low)))


def _shares(lengths: dict[str, float], keys: Sequence[str]) -> dict[str, float] | None:
    total = sum(lengths.values())
    if total <= 0:
        return None
    return {k: round(lengths.get(k, 0.0) / total, 2) for k in keys}


def compute_facts(
    base_m: float, mid_m: float, top_m: float, terrain: dict[str, Any] | None
) -> Facts:
    features = terrain or {}
    lines = [f["properties"] for f in features.get("runs", {}).get("features", [])]
    runs = [r for r in lines if r.get("piste_type", "downhill") == "downhill"]
    lifts = dict.fromkeys(("gondola", "chairlift", "drag", "other"), 0)
    for lift in features.get("lifts", {}).get("features", []):
        lifts[LIFT_GROUPS.get(lift["properties"].get("aerialway"), "other")] += 1

    length = sum(r["length_m"] for r in runs)
    # A line named as an uphill route is mapped as a run but is not one a skier would call longest.
    named_down = [r for r in runs if "uphill" not in (r.get("name") or "").lower()]
    longest = max(named_down, key=lambda r: (r["length_m"], r.get("name") or ""), default=None)
    by_difficulty: dict[str, float] = {}
    by_facing: dict[str, float] = {}
    for run in runs:
        group = DIFFICULTY_GROUPS.get(run.get("difficulty"))
        if group:
            by_difficulty[group] = by_difficulty.get(group, 0.0) + run["length_m"]
        if run.get("aspect") in DIRECTIONS:
            by_facing[run["aspect"]] = by_facing.get(run["aspect"], 0.0) + run["length_m"]
    difficulty = _shares(by_difficulty, ("easy", "intermediate", "advanced", "expert"))
    facing = _shares(by_facing, DIRECTIONS)
    high = sum(r["length_m"] * _share_above(r, mid_m) for r in runs)

    return Facts(
        base_m=round(base_m),
        top_m=round(top_m),
        vertical_m=round(top_m) - round(base_m),
        lifts=Lifts(total=sum(lifts.values()), **lifts),
        runs=Runs(
            count=len(runs),
            length_km=round(length / 1000, 1),
            longest_km=round(longest["length_m"] / 1000, 1) if longest else None,
            longest_name=(longest.get("name") or None) if longest else None,
        ),
        difficulty_share=Difficulty(**difficulty) if difficulty else None,
        facing_share=facing,
        facing_text=facing_sentence(facing) if facing else None,
        high_share=round(high / length, 2) if length > 0 else None,
        coverage="sparse" if len(runs) < SPARSE_RUNS else "good",
    )


def check_links(links: LinksFile, ids: Sequence[str]) -> None:
    unknown = sorted(set(links.resorts) - set(ids))
    missing = sorted(set(ids) - set(links.resorts))
    if unknown or missing:
        raise ValueError(f"links.json: unknown resorts {unknown}, missing resorts {missing}")
    for rid, rows in links.resorts.items():
        kinds = [r.kind for r in rows]
        urls = [r.url for r in rows]
        if kinds.count("official") != 1 or len(kinds) != len(set(kinds)):
            raise ValueError(f"{rid}: needs one official link and no repeated kind")
        if len(urls) != len(set(urls)):
            raise ValueError(f"{rid}: the same address appears twice")
        for url in urls:
            TypeAdapter(HttpUrl).validate_python(url)
            if not url.startswith("https://"):
                raise ValueError(f"{rid}: not https: {url}")


def build(resorts: Sequence[Resort], links: LinksFile, terrain_dir: Path) -> MetaFile:
    check_links(links, [r.id for r in resorts])
    out: dict[str, ResortMeta] = {}
    terrain_dates: list[str] = []
    for resort in resorts:
        path = terrain_dir / f"{resort.id}.json"
        terrain = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        if terrain:
            terrain_dates.append(str(terrain.get("generated_at", ""))[:10])
        e = resort.elevation
        out[resort.id] = ResortMeta(
            facts=compute_facts(e.base_m, e.mid_m, e.top_m, terrain),
            links=[
                Link(
                    kind=x.kind,
                    url=x.url,
                    label=x.label,
                    lang=x.lang,
                    blocked=x.checked == "blocked",
                )
                for x in links.resorts[resort.id]
            ],
        )
    checked = max(x.checked_on for rows in links.resorts.values() for x in rows)
    return MetaFile(
        schema_version=SCHEMA_VERSION,
        generated_on=max([checked, *terrain_dates]),
        links_checked_on=checked,
        attribution=ATTRIBUTION,
        resorts=out,
    )


def render(meta: MetaFile) -> str:
    """Compact JSON with sorted keys and one resort per line, so diffs stay readable."""

    def dump(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

    data = meta.model_dump(mode="json", exclude_defaults=False)
    for entry in data["resorts"].values():
        for link in entry["links"]:
            if not link["blocked"]:
                del link["blocked"]
    resorts = data.pop("resorts")
    head = dump(data)[:-1]
    rows = ",\n".join(f"{dump(k)}:{dump(resorts[k])}" for k in sorted(resorts))
    return f'{head},"resorts":{{\n{rows}\n}}}}\n'


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT_PATH)
    args = parser.parse_args(argv)
    links = LinksFile.model_validate_json(LINKS_PATH.read_text(encoding="utf-8"))
    text = render(build(load_registry().resorts, links, TERRAIN_DIR))
    size = len(text.encode("utf-8"))
    if size > MAX_BYTES:
        print(f"meta: {size} bytes is over the {MAX_BYTES} byte budget", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text, encoding="utf-8")
    print(f"meta: wrote {args.out} ({size} bytes)")
    return 0
