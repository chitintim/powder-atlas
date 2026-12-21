"""Ground evidence: the best open evidence of snow on the ground, per band and slope group.

The snow model replays only the last days, so it never knows what lies under the new snow. The
early-season gate (spec 5.5 D8, amended 2026-12-21) asks "is there snow on the ground at all?".
This module collects the evidence for that question and says where each number came from:

1. The newest Meteo-France bulletin SNOW-DEPTH table of the resort's massif (Licence Ouverte 2.0;
   depth in cm at a few altitudes, north and south columns), interpolated in altitude. Only the
   snow-depth table is read. Nothing from the bulletin's danger assessment is used here.
2. Otherwise the weather model's own depth at the grid cell (coarse: it averages valleys and
   peaks), as before.
3. Our own modelled snow of the last days, as a floor (applied by the caller; see ``gate_fires``).

Every rule marked HEURISTIC is a judgement, not a measurement. Pure functions, no network: the
bulletin files are read from the avalanche stage's cache.
"""

from __future__ import annotations

import json
import logging
import math
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from powder_atlas.avalanche.bra import norm_name, parse_bra
from powder_atlas.avalanche.models import Bulletin, SnowDepth
from powder_atlas.registry.load import REGISTRY_DIR

from .params import DEFAULT_PARAMS, ModelParams

log = logging.getLogger(__name__)

REPO = Path(__file__).resolve().parents[3]
AVALANCHE_CACHE = REPO / "data" / "cache" / "avalanche"
AVALANCHE_REGIONS = REGISTRY_DIR / "avalanche_regions.json"

SOURCE_BULLETIN = "bulletin"
SOURCE_MODEL = "model cell"
SOURCE_NONE = "none"

ATTRIBUTION_METEO_FRANCE = (
    "Snow-depth figures from the Météo-France avalanche bulletins (BRA), Licence Ouverte 2.0, "
    "via data.gouv.fr"
)

# HEURISTIC. Slope groups for the bulletin's two columns. The bulletin tabulates "north" and
# "south" slopes without defining the split; a cell is read from the north column when its
# aspect faces north or east (N, NE, E, NW), else from the south column (SE, S, SW, W). East is
# the one arbitrary choice: the morning sun makes it closer to south in spring, the shade side
# in midwinter. The bulletin's own wording is not published as a rule.
NORTH_GROUP = "north"
SOUTH_GROUP = "south"
NORTH_ASPECTS = frozenset({"N", "NE", "E", "NW"})


def aspect_group(aspect: str) -> str:
    """HEURISTIC mapping of one of the 8 aspects to the bulletin's north or south column."""
    return NORTH_GROUP if aspect in NORTH_ASPECTS else SOUTH_GROUP


@dataclass(frozen=True)
class BulletinGround:
    """The snow-depth table of one massif bulletin (a copy of the published numbers)."""

    massif: str
    date: date  # the table's own date (ENNEIGEMENT DATE), else the issue date
    limit_north_m: int | None
    limit_south_m: int | None
    levels: tuple[tuple[int, float | None, float | None], ...]  # (altitude m, north cm, south cm)


@dataclass(frozen=True)
class GroundEvidence:
    """The best evidence for one band and slope group.

    ``depth_cm`` is None only when ``source`` is "none". ``altitude_m`` is the band height the
    figure refers to, ``group`` the slope group, both for the sentence.
    """

    source: str
    depth_cm: float | None
    date: str | None  # ISO date of the evidence (bulletin table date, or the snapshot day)
    altitude_m: int | None = None
    group: str | None = None
    limit_m: int | None = None  # bulletin snow limit for this group, if the band is below it


NO_EVIDENCE = GroundEvidence(SOURCE_NONE, None, None)


def bulletin_ground(b: Bulletin) -> BulletinGround | None:
    """Pick the snow-depth table out of a parsed bulletin (None if it has no usable table)."""
    sd: SnowDepth | None = b.snow_depth
    if sd is None or not sd.levels:
        return None
    try:
        d = date.fromisoformat(sd.date) if sd.date else b.issued_at.date()
    except ValueError:
        d = b.issued_at.date()
    levels = tuple(sorted((lv.altitude_m, lv.north_cm, lv.south_cm) for lv in sd.levels))
    return BulletinGround(
        massif=b.massif_name,
        date=d,
        limit_north_m=sd.limit_north_m,
        limit_south_m=sd.limit_south_m,
        levels=levels,
    )


def interpolate_depth_cm(
    bg: BulletinGround, height_m: float, group: str, p: ModelParams = DEFAULT_PARAMS
) -> float | None:
    """Bulletin snow depth (cm) at ``height_m`` for a slope group, or None (no evidence).

    Rules (HEURISTIC, spec 5.5 D8):
    - below the bulletin's stated snow limit for the group the depth is 0;
    - otherwise linear in altitude between the table's rows that have a value for the group;
    - beyond the lowest or highest row by at most ``ground_extrap_m`` (300 m) the end value is
      held (no slope is extrapolated); beyond that there is no bulletin evidence (None).
    """
    limit = bg.limit_north_m if group == NORTH_GROUP else bg.limit_south_m
    if limit is not None and height_m < limit:
        return 0.0
    pts = [
        (float(a), float(n if group == NORTH_GROUP else s))
        for a, n, s in bg.levels
        if (n if group == NORTH_GROUP else s) is not None
    ]
    if not pts:
        return None
    lo, hi = pts[0][0], pts[-1][0]
    if height_m < lo - p.ground_extrap_m or height_m > hi + p.ground_extrap_m:
        return None
    if height_m <= lo:
        return max(0.0, pts[0][1])
    if height_m >= hi:
        return max(0.0, pts[-1][1])
    for (a0, v0), (a1, v1) in zip(pts, pts[1:], strict=False):
        if a0 <= height_m <= a1:
            f = (height_m - a0) / (a1 - a0)
            return max(0.0, v0 + f * (v1 - v0))
    return None  # unreachable: height_m lies inside [lo, hi]


def bulletin_is_fresh(bg: BulletinGround, today: date, p: ModelParams = DEFAULT_PARAMS) -> bool:
    """True if the table is at most ``ground_max_age_days`` (7) old on ``today``.

    A table dated after ``today`` (build clock behind the data) counts as fresh.
    """
    return (today - bg.date).days <= p.ground_max_age_days


def ground_evidence(
    *,
    height_m: float,
    group: str,
    model_cell_m: float | None,
    snap_date: date | None,
    bulletin: BulletinGround | None,
    today: date,
    p: ModelParams = DEFAULT_PARAMS,
) -> GroundEvidence:
    """The best evidence for one band and slope group: bulletin, else model cell, else none."""
    if bulletin is not None and bulletin_is_fresh(bulletin, today, p):
        cm = interpolate_depth_cm(bulletin, height_m, group, p)
        if cm is not None:
            limit = bulletin.limit_north_m if group == NORTH_GROUP else bulletin.limit_south_m
            return GroundEvidence(
                SOURCE_BULLETIN,
                cm,
                bulletin.date.isoformat(),
                int(round(height_m)),
                group,
                limit if cm == 0.0 and limit is not None and height_m < limit else None,
            )
    if model_cell_m is not None and math.isfinite(model_cell_m):
        return GroundEvidence(
            SOURCE_MODEL,
            100.0 * max(0.0, float(model_cell_m)),
            snap_date.isoformat() if snap_date else None,
            int(round(height_m)),
            group,
        )
    return NO_EVIDENCE


def gate_fires(ev: GroundEvidence, floor_cm: float, p: ModelParams = DEFAULT_PARAMS) -> bool:
    """The early-season gate (spec 5.5 D8): the BEST evidence of snow on the ground is thin.

    The depth that counts is the evidence or the floor, whichever is larger: the ground has at
    least what the model itself says fell and has not melted. The threshold depends on the
    source: ``gate_snow_depth_m`` (0.30 m) for a bulletin figure, the lower
    ``gate_model_cell_m`` for the coarse model cell (HEURISTIC, docs/evaluation/08). With no
    evidence at all the gate does not fire (as before; ``thin_cover_unknown`` logic is unchanged).
    """
    if ev.depth_cm is None:
        return False
    limit_m = p.gate_snow_depth_m if ev.source == SOURCE_BULLETIN else p.gate_model_cell_m
    return max(ev.depth_cm, floor_cm) < 100.0 * limit_m


# ---------------------------------------------------------------------------------------
# reading the avalanche stage's cache (offline)


def load_cached_bulletins(cache_dir: Path = AVALANCHE_CACHE) -> dict[str, BulletinGround]:
    """Newest snow-depth table per massif (key ``norm_name``) from the cached bulletin XML.

    No network. A file that cannot be parsed or has no snow-depth table is skipped. When the
    cache holds several bulletins of a massif, the one with the newest table date wins.
    """
    out: dict[str, BulletinGround] = {}
    if not cache_dir.is_dir():
        return out
    for path in sorted(cache_dir.glob("*.xml")):
        try:
            bg = bulletin_ground(parse_bra(path.read_text(encoding="utf-8"), path.name))
        except Exception:  # unreadable or not a bulletin: skip, never fail the pipeline
            log.debug("ignoring %s: not a readable bulletin", path.name)
            continue
        if bg is None:
            continue
        key = norm_name(bg.massif)
        if key not in out or bg.date > out[key].date:
            out[key] = bg
    return out


def massif_keys(path: Path = AVALANCHE_REGIONS) -> dict[str, str]:
    """Resort id -> ``norm_name`` of its Meteo-France massif (resorts of other providers absent)."""
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {
        str(r["resort_id"]): norm_name(r["region_name"])
        for r in rows
        if isinstance(r, dict) and r.get("provider") == "meteo-france" and r.get("region_name")
    }


def bulletin_for_resort(
    resort_id: str,
    bulletins: dict[str, BulletinGround] | None = None,
    keys: dict[str, str] | None = None,
) -> BulletinGround | None:
    """The cached snow-depth table of the resort's massif, or None."""
    keys = massif_keys() if keys is None else keys
    bulletins = load_cached_bulletins() if bulletins is None else bulletins
    k = keys.get(resort_id)
    return bulletins.get(k) if k else None


# ---------------------------------------------------------------------------------------
# the context the snapshot collector uses


@dataclass(frozen=True)
class GroundContext:
    """What ``make_collector`` needs to decide the gate: the resort's table and the dates."""

    bulletin: BulletinGround | None
    today: date  # local date of the build: the bulletin's age is counted from here
    snap_dates: dict[int, date]  # hour index of a snapshot -> its local date
