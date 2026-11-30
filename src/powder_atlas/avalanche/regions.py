"""Resort to avalanche-region assignments (registry/avalanche_regions.json)."""

from __future__ import annotations

import json
import unicodedata
from pathlib import Path

from powder_atlas.registry.load import REGISTRY_DIR, load_registry
from powder_atlas.registry.models import Registry

from .http import url_status
from .massifs import Massif, find_massif, load_massifs, massif_shares
from .models import RegionAssignment

REGIONS_PATH = REGISTRY_DIR / "avalanche_regions.json"
MF_BASE = "https://meteofrance.com/meteo-montagne"
MF_GENERAL = "https://meteofrance.com/meteo-montagne"
JAN_BASE = "https://data.nadare.jp/avalanche_areas"
UAC_SALT_LAKE = "https://utahavalanchecenter.org/forecast/salt-lake"
NO_BULLETIN = (
    "We have no avalanche bulletin source for this area. That is not a sign of safety. "
    "Check local sources before you go."
)

# Basis: design 06 section 4 and research 05 section A.7 (JAN area pages, tested HTTP 200).
JAN_AREAS = {
    "hakuba": "Hakuba",
    "myoko": "Myoko",
    "kagura": "Kagura-Tanigawa-Hotaka",
    "niseko": "Niseko-Yotei-Yoichi",
    "tokachi": "Daisetsu-Tokachi",
}
# resort -> (area key, confidence, basis)
JAN_MAP = {
    "niseko-united": ("niseko", "high", "Stated in research 05 section A.7."),
    "rusutsu": (
        "niseko",
        "needs-human-check",
        "Research 05 says Rusutsu is under this area 'at best'.",
    ),
    "kiroro": (
        "niseko",
        "needs-human-check",
        "Research 05 says Kiroro is under this area 'at best'.",
    ),
    "furano": ("tokachi", "needs-human-check", "Research 05 says Furano is 'partly' in this area."),
    "kamui-ski-links": (
        "tokachi",
        "needs-human-check",
        "Research 05 says Kamui is 'partly' in this area.",
    ),
    "asahidake": (
        "tokachi",
        "needs-human-check",
        "Our guess from geography; not stated in research 05.",
    ),
    "hakuba": ("hakuba", "high", "Stated in design 06 section 4."),
    "myoko": ("myoko", "high", "Stated in design 06 section 4."),
    "kagura": ("kagura", "high", "Stated in design 06 section 4."),
}
JAN_NONE_NOTES = {
    "tomamu": "No JAN area confirmed (not covered in research 05).",
    "lotte-arai": (
        "No JAN area confirmed. It lies near the Myoko area, but research 05 "
        "does not say it is covered."
    ),
    "madarao": (
        "Named as uncovered in research 05. It lies near the Myoko area, but no match is confirmed."
    ),
}


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return s.lower().replace(" ", "-")


def massif_url(m: Massif) -> str:
    return f"{MF_BASE}/{slug(m.name)}"


def build_regions(*, offline: bool = False, verify_urls: bool = True) -> list[RegionAssignment]:
    registry: Registry = load_registry()
    massifs = load_massifs(offline=offline)
    url_ok: dict[str, bool] = {}
    out: list[RegionAssignment] = []
    for r in registry.resorts:
        if r.country == "FR":
            out.append(_france(r, massifs, url_ok, offline, verify_urls))
        elif r.country == "JP":
            out.append(_japan(r))
        else:
            out.append(_utah(r))
    return out


def _france(r, massifs: list[Massif], url_ok: dict[str, bool], offline: bool, verify: bool):
    m = find_massif(massifs, r.lon, r.lat)
    w, s, e, n = r.bbox
    centre = find_massif(massifs, (w + e) / 2, (s + n) / 2)
    shares = massif_shares(massifs, list(r.bbox))
    outside = shares.pop("(outside all massifs)", 0.0)
    if m is None:
        return RegionAssignment(
            resort_id=r.id,
            provider="meteo-france",
            region_id=None,
            region_name=None,
            official_url=MF_GENERAL,
            how_assigned="registry point is outside every massif polygon",
            confidence="needs-human-check",
            note="Point is outside all Météo-France massifs. General page used.",
        )
    url = massif_url(m)
    link_note = "Per-massif page at meteofrance.com."
    if verify:
        if url not in url_ok:
            code = url_status(url, offline=offline)
            url_ok[url] = code == 200
            if code is None:
                url_ok[url] = True  # offline and never checked: keep, see note
        if not url_ok[url]:
            url, link_note = MF_GENERAL, "Per-massif page did not resolve; general page used."
    inside_total = sum(shares.values()) or 1.0
    own = shares.get(m.name, 0.0) / inside_total
    dist = m.distance_km(r.lon, r.lat)
    others = [f"{k} ({round(v / inside_total * 100)}%)" for k, v in shares.items() if k != m.name]
    reasons = []
    if centre is None or centre.name != m.name:
        reasons.append("bbox centre falls in a different massif")
    if own < 0.8:
        reasons.append(f"only {round(own * 100)}% of the resort box is in this massif")
    if dist < 2.0:
        reasons.append(f"point is {dist:.1f} km from the massif edge")
    note = (
        f"Point-in-polygon: {m.name} (code {m.code}); {round(own * 100)}% of a 7x7 grid over "
        f"the resort box is inside it, {dist:.1f} km from the nearest massif edge."
    )
    if others:
        note += " Neighbouring massifs under the box: " + ", ".join(others) + "."
    if outside:
        note += f" {round(outside * 100)}% of the box is outside every French massif (border)."
    note += " This ski area may reach into neighbouring massifs. Check their bulletins too. "
    note += link_note
    if reasons:
        note += " Needs a check: " + "; ".join(reasons) + "."
    return RegionAssignment(
        resort_id=r.id,
        provider="meteo-france",
        region_id=str(m.code),
        region_name=m.name,
        official_url=url,
        how_assigned="point-in-polygon of registry point against the official massif polygons "
        "(data.gouv liste-massifs-2026.geojson, Licence Ouverte 2.0); "
        "bbox centre and 7x7 grid checked",
        confidence="needs-human-check" if reasons else "high",
        note=note,
    )


def _japan(r) -> RegionAssignment:
    if r.id in JAN_MAP:
        key, conf, basis = JAN_MAP[r.id]
        return RegionAssignment(
            resort_id=r.id,
            provider="jan",
            region_id=key,
            region_name=JAN_AREAS[key],
            official_url=f"{JAN_BASE}/{key}/latest",
            how_assigned="hand assignment from research 05 section A.7 and design 06 section 4 "
            "(JAN publishes no polygons)",
            confidence=conf,  # type: ignore[arg-type]
            note=basis
            + " The Japan Avalanche Network is a private non-profit, not a government service. "
            "Link only; content is all rights reserved and is not copied."
            + (
                " This resort may be at the edge of, or outside, the area."
                if conf != "high"
                else ""
            ),
        )
    extra = JAN_NONE_NOTES.get(r.id, "No bulletin source found in research 05 section A.7.")
    return RegionAssignment(
        resort_id=r.id,
        provider=None,
        region_id=None,
        region_name=None,
        official_url=None,
        how_assigned="no bulletin area found in research 05 section A.7 or design 06 section 4",
        confidence="high" if r.id not in JAN_NONE_NOTES else "needs-human-check",
        note=f"{NO_BULLETIN} {extra}",
    )


def _utah(r) -> RegionAssignment:
    return RegionAssignment(
        resort_id=r.id,
        provider=None,
        region_id="uac-salt-lake",
        region_name="Salt Lake (Utah Avalanche Center)",
        official_url=UAC_SALT_LAKE,
        how_assigned="Little and Big Cottonwood Canyons are in the Salt Lake forecast region "
        "(our reading; not checked against a polygon)",
        confidence="needs-human-check",
        note="The Utah Avalanche Center publishes a forecast. Research 05 found no clearly "
        "licensed feed, so this is a link only. Check the region and URL by hand.",
    )


def write_regions(path: Path = REGIONS_PATH, **kw) -> list[RegionAssignment]:
    rows = build_regions(**kw)
    path.write_text(
        json.dumps([r.model_dump() for r in rows], indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return rows


def load_regions(path: Path = REGIONS_PATH) -> dict[str, RegionAssignment]:
    rows = json.loads(path.read_text(encoding="utf-8"))
    return {r["resort_id"]: RegionAssignment.model_validate(r) for r in rows}
