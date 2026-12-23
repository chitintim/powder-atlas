"""Plain-English text: the ``why`` sentences, the day headline and the day confidence.

Spec section 8. Text is for skiers: short sentences, numbers with units, a gloss for every
technical word, never "NaN" or "None".
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.snow.bandmet import BandMet, ResortMet
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import ASPECT_NAMES, CellSnapshot

from .classify import classify, compute_flags
from .components import Components, compute_components, score_from_components

BAND_LABEL = {"base": "lower mountain", "mid": "mid mountain", "top": "upper mountain"}
ASPECT_LABEL = {
    "N": "north",
    "NE": "north-east",
    "E": "east",
    "SE": "south-east",
    "S": "south",
    "SW": "south-west",
    "W": "west",
    "NW": "north-west",
}
BAND_RANK = {"base": 0, "mid": 1, "top": 2}

CLASS_PHRASE = {
    "cold_powder": "cold powder",
    "powder": "powder",
    "heavy_powder": "heavy powder",
    "settled_powder": "settled powder",
    "wind_affected": "wind-affected snow",
    "wind_slab": "wind-packed snow",
    "dust_on_crust": "new snow on a crust",
    "sun_crust": "sun crust",
    "melt_freeze_crust": "melt-freeze crust",
    "rain_crust": "rain crust",
    "wet_snow": "wet snow",
    "firm": "firm snow",
    "unknown": "no fresh snow",
}

_UNDER_NAME = {
    "rain": "hard rain crust",
    "melt_freeze": "melt-freeze crust",
    "sun": "sun crust",
    "wind_slab": "wind-packed layer (hard, dense snow)",
    "wet": "layer of wet snow",
}
_UNDER_SHORT = {
    "rain": "rain crust",
    "melt_freeze": "melt-freeze crust",
    "sun": "sun crust",
    "wind_slab": "wind-packed layer",
    "wet": "wet layer",
}


@dataclass(frozen=True)
class ScoredCell:
    """A cell with everything the export needs."""

    band: str
    aspect: str
    snap: CellSnapshot
    comp: Components
    score: int
    cls: str
    flags: list[str]
    why: list[str]


def score_cell(band: str, snap: CellSnapshot, p: ModelParams = DEFAULT_PARAMS) -> ScoredCell:
    comp = compute_components(snap, p)
    flags = compute_flags(snap, p)
    cls = classify(snap, flags, p)
    return ScoredCell(
        band=band,
        aspect=snap.aspect,
        snap=snap,
        comp=comp,
        score=score_from_components(comp),
        cls=cls,
        flags=flags,
        why=why_sentences(snap, comp, flags, cls, p),
    )


# ---------------------------------------------------------------------------------------
# why


def depth_for_display(d: float, p: ModelParams = DEFAULT_PARAMS) -> int:
    """Depth for display, in the text AND in the files: 1 cm steps below 20 cm, 5 cm steps from
    20 cm up. Halves round up (one rule everywhere; review finding 11)."""
    if d < p.depth_round_below_cm:
        return int(math.floor(d + 0.5))
    return int(p.depth_round_step_cm * math.floor(d / p.depth_round_step_cm + 0.5))


def density_for_display(rho: float, p: ModelParams = DEFAULT_PARAMS) -> int:
    """Density for display: nearest 5 kg/m3, halves up."""
    return int(p.density_round_kg_m3 * math.floor(rho / p.density_round_kg_m3 + 0.5))


_cm = depth_for_display
_rho = density_for_display


_GATE_TAIL = "New snow may sit on grass or rocks."
GATE_SENTENCE = f"The weather model has little or no snow on the ground here. {_GATE_TAIL}"


_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _day_month(iso: str | None) -> str | None:
    try:
        y, m, d = (int(x) for x in (iso or "").split("-"))
        return f"{d} {_MONTHS[m - 1]}"
    except (ValueError, IndexError):
        return None


def gate_sentence(s: CellSnapshot, p: ModelParams = DEFAULT_PARAMS) -> str:
    """The early-season sentence, naming its evidence (spec 8.1, amended 2026-12-21).

    Without evidence on the snapshot it is the generic ``GATE_SENTENCE``. Never says how safe
    anything is: it reports a snow depth and its source, nothing else.
    """
    ev = s.ground
    if ev is None or ev.depth_cm is None:
        return GATE_SENTENCE
    tail = f". {_GATE_TAIL}"
    if ev.source == "bulletin":
        when = _day_month(ev.date)
        slopes = "north" if ev.group == "north" else "south"
        alt = int(50 * math.floor((ev.altitude_m or 0) / 50.0 + 0.5))
        head = f"The avalanche bulletin of {when}" if when else "The avalanche bulletin"
        if ev.depth_cm < 0.5:
            if ev.limit_m:
                return (
                    f"{head} puts the snow limit on {slopes}-facing slopes at {ev.limit_m:,} m. "
                    f"This part of the mountain is at {alt:,} m{tail}"
                )
            return f"{head} gives no snow at {alt:,} m on {slopes}-facing slopes{tail}"
        cm = _cm(ev.depth_cm, p)
        return f"{head} gives about {cm} cm at {alt:,} m on {slopes}-facing slopes{tail}"
    where = "The weather model's grid square here"
    if ev.depth_cm < 0.5:
        return f"{where} has no snow on the ground{tail}"
    return f"{where} has about {_cm(ev.depth_cm, p)} cm on the ground{tail}"


def _is_gate_sentence(x: str) -> bool:
    return x.endswith(_GATE_TAIL)


def density_word(rho: float, p: ModelParams = DEFAULT_PARAMS) -> str:
    """Skier word for a snow density. The bins use the DISPLAYED (5 kg/m3) value, so a sentence
    never says "very light" next to a number above the bin; the last bin is the class cut
    ``heavy_rho_kg_m3`` (unrounded), so "medium-weight" and ``heavy_powder`` never disagree."""
    lo, mid, hi = p.density_bins_kg_m3
    r = density_for_display(rho, p)
    if r <= lo:
        return "very light"
    if r <= mid:
        return "light"
    if rho < hi:
        return "medium-weight"
    return "heavy"


def _density_sentence(rho: float, p: ModelParams) -> str:
    r = density_for_display(rho, p)
    word = density_word(rho, p)
    if word == "heavy":
        return f"Heavy, dense snow (about {r} kg/m³)."
    return f"{word.capitalize()} snow (about {r} kg/m³)."


# How much more one amount must be than another before the text quotes them as different.
CLEARLY_MORE_CM = 5
CLEARLY_MORE_RATIO = 1.5


def _clearly_more(a: int, b: int) -> bool:
    return a - b >= CLEARLY_MORE_CM and a >= CLEARLY_MORE_RATIO * b


def _old_snow(s: CellSnapshot) -> bool:
    """True if nothing has fallen here in the last 24 hours."""
    return math.isfinite(s.hours_since_snow) and s.hours_since_snow >= 24


def _on_top_sentence(s: CellSnapshot, start: str) -> str:
    tail = ", from earlier falls" if _old_snow(s) else ""
    return f"{start} {_cm(s.powder_depth_cm)} cm of loose snow on top{tail}."


def _depth_limit_sentence(s: CellSnapshot) -> str:
    d = _cm(s.powder_depth_cm)
    under = {
        "sun": "under the crust",
        "melt_freeze": "under the crust",
        "rain": "under the crust",
        "wet": "under the wet surface layer",
    }.get(s.top or "none")
    if d < 1:
        return f"No loose snow sits {under}." if under else "There is almost no loose snow on top."
    if under:
        return f"Only about {d} cm of loose snow {under}."
    return _on_top_sentence(s, "Only about")


def _surface_sentence(s: CellSnapshot) -> str:
    return {
        "sun": "A thin sun crust sits on top: a sun-melted surface, frozen again.",
        "melt_freeze": "A melt-freeze crust (snow that thawed, then froze hard) is on top.",
        "rain": "A hard rain crust is on top: rain-soaked snow, frozen hard.",
        "wet": "The surface is wet and heavy.",
    }.get(
        s.top or "none",
        "Sun on this slope is warming the snow, so the surface is getting heavy.",
    )


# Flags that have no sentence of their own, and why (contract: every flag has a sentence or a
# documented reason; tests/score enumerates the flags). Their facts are already said by the
# component sentences below, and a second sentence would repeat them.
FLAGS_WITHOUT_OWN_SENTENCE = {
    "wind_affected": "said by the wind component sentence and by wind_scoured / wind_loaded",
    "sun_affected": "said by the surface sentence about the sun-warmed slope",
    "refrozen": "said by the crust sentences of the surface and underneath components",
    "upside_down": "said by the layering component sentence",
}


def _flag_sentence(flag: str, s: CellSnapshot) -> str | None:
    if flag == "wind_scoured":
        return "This is a wind-stripped slope: expect a firm, thin cover."
    if flag == "wind_loaded":
        return "This slope holds wind-drifted snow: a hard, packed layer is on top."
    if flag == "rain_on_snow":
        return "The model has rain on the snow in the 24 hours to 09:00 that day."
    if flag == "rain_snow_line_near":
        return "The rain-snow line is close to this height."
    if flag == "right_side_up":
        return "Lighter snow sits on top of heavier snow, so skis stay on top more easily."
    if flag == "thin_cover_unknown":
        d = _cm(s.powder_depth_cm)
        if d < 1:
            return "We do not know what is under the snow; it may be firm or bare in places."
        return (
            f"We do not know what is under the snow. With only about {d} cm, it may be firm or "
            "bare in places."
        )
    return None


def _gap_sentence(s: CellSnapshot, has_snow: bool) -> str:
    n = s.data_gap_hours
    unit = "hour" if n == 1 else "hours"
    if has_snow:
        return (
            f"Weather data are missing for {n} {unit} of this snow's build-up, "
            "so treat it with care."
        )
    return f"Weather data are missing for {n} {unit}, so the model may be missing snow."


def _no_snow_span(s: CellSnapshot) -> str:
    """The time the weather data cover, ending at 09:00 on the day shown."""
    n = max(1, s.window_h // 24)
    span = f"{n} days" if n > 1 else "24 hours"
    return f"in the {span} to 09:00 that day"


def why_sentences(
    s: CellSnapshot,
    c: Components,
    flags: list[str],
    cls: str,
    p: ModelParams = DEFAULT_PARAMS,
) -> list[str]:
    """2 to 5 short sentences, most limiting factor first (spec 8.1)."""
    if s.n_cohorts == 0:
        out = [f"No snow in the weather data {_no_snow_span(s)}."]
        if s.data_gap_hours > 0:
            out.insert(0, _gap_sentence(s, False))
        # A crust and "grass or rocks" never go together: the gate wins.
        if s.old in ("sun_crust", "melt_freeze_crust", "rain_crust") and not s.base_gate:
            out.append("The old surface is a hard crust.")
        else:
            out.append("We do not know what the old surface is: it may be firm, icy or bare.")
        out.append(
            gate_sentence(s, p)
            if s.base_gate
            else "This tool tracks new snow only. It does not know the snow depth on the ground."
        )
        return out

    out: list[str] = []
    if s.data_gap_hours > 0:
        out.append(_gap_sentence(s, True))
    used = {"depth": False, "density": False}
    comps = c.as_dict()
    limiting = sorted(
        (
            (v, k)
            for k, v in comps.items()
            if v < (p.why_layer_limit if k == "layering" else p.why_limit)
        )
    )[:3]
    mentions_temp = False
    gate_said = False
    for _, key in limiting:
        if key == "depth":
            out.append(_depth_limit_sentence(s))
            used["depth"] = True
        elif key == "density":
            if s.surface_density_kg_m3 is not None:
                out.append(
                    f"The snow is dense (about {_rho(s.surface_density_kg_m3, p)} kg/m³), "
                    "so it will not feel light."
                )
                used["density"] = True
        elif key == "wind":
            if s.w10 >= 0.05:
                out.append(
                    f"Wind-packed or wind-moved snow here ({int(round(100 * s.w10))} % of "
                    "the top 10 cm)."
                )
        elif key == "surface":
            out.append(_surface_sentence(s))
            mentions_temp = True
        elif key == "layering":
            out.append(
                "Heavier snow sits on top of lighter snow (an upside-down storm), so skis may "
                "sink through."
            )
        elif key == "underneath":
            if s.under in _UNDER_NAME:
                which = "loose" if _old_snow(s) else "new"
                out.append(
                    f"That {which} snow lies on a {_UNDER_NAME[s.under]}: expect to feel it."
                )
            elif s.base_gate:
                out.append(gate_sentence(s, p))
                gate_said = True
    if cls == "settled_powder" and s.hours_since_snow != float("inf"):
        n = int(s.hours_since_snow // 24)
        age = "less than a day" if n < 1 else "about 1 day" if n == 1 else f"about {n} days"
        out.append(f"This is settled snow, {age} old by 09:00 that day.")
    n_flag = 0
    for f in (
        "wind_scoured",
        "wind_loaded",
        "rain_on_snow",
        "rain_snow_line_near",
        "gate",
        "thin_cover_unknown",
    ):
        if f == "gate":
            if s.base_gate and not gate_said and n_flag < 2 and not any("crust" in x for x in out):
                out.append(gate_sentence(s, p))
                gate_said = True
                n_flag += 1
            continue
        if f in flags and n_flag < 2:
            sent = _flag_sentence(f, s)
            if sent:
                out.append(sent)
                n_flag += 1
    if not used["depth"] and c.depth >= p.why_asset:
        out.append(_on_top_sentence(s, "About"))
        used["depth"] = True
    if not used["density"] and c.density >= p.why_asset and s.surface_density_kg_m3 is not None:
        out.append(_density_sentence(s.surface_density_kg_m3, p))
        used["density"] = True
    # A crust and "grass or rocks" never go together: the crust is the more specific statement.
    if any("crust" in x for x in out):
        out = [x for x in out if not _is_gate_sentence(x)]
    if "right_side_up" in flags and len(out) < p.why_max_sentences:
        out.append(_flag_sentence("right_side_up", s) or "")
    if s.t24_c <= p.cold_context_t_c and not mentions_temp and len(out) < p.why_max_sentences:
        out.append(f"It is cold ({int(round(s.t24_c))} °C), so the snow stays dry.")
    if len(out) < 3:
        if not used["depth"] and s.powder_depth_cm >= 1:
            out.append(_on_top_sentence(s, "About"))
        if len(out) < 3 and s.surface_density_kg_m3 is not None and not used["density"]:
            out.append(_density_sentence(s.surface_density_kg_m3, p))
    if len(out) < 2:
        out.append("There is very little loose snow to ski on here.")
    return out[: p.why_max_sentences]


# ---------------------------------------------------------------------------------------
# headline


def _height_words(band: str) -> str:
    """Names the height of a new-snow amount. Empty at mid mountain, the height of the figure
    the website labels beside the headline."""
    return "" if band == "mid" else f" on the {BAND_LABEL[band]}"


def _limiting_phrase(cell: ScoredCell, p: ModelParams, new_cm: int | None = None) -> str | None:
    s, c = cell.snap, cell.comp
    if s.n_cohorts == 0:
        return f"no snow in the weather data {_no_snow_span(s)}"
    if s.under in ("rain", "melt_freeze", "sun") and c.depth < p.why_limit:
        # An amount, not an adjective: "a dusting" only for a few cm (review finding 5).
        d = _cm(s.powder_depth_cm)
        # The amount is all the loose snow, so it is "new" only if the day's new snow covers it.
        if new_cm is None:
            which = "loose"
        elif new_cm < 1:
            which = "older"
        elif d > new_cm:
            which = "recent"
        else:
            which = "new"
        amount = "a dusting" if s.powder_depth_cm <= p.dusting_max_cm else f"about {d} cm"
        height = _height_words(cell.band)
        return f"{_UNDER_SHORT[s.under]} under {amount} of {which} snow{height}"
    cands = sorted((v, k) for k, v in c.as_dict().items() if v < 0.9)
    for _, k in cands:
        ph = _component_phrase(k, cell)
        if ph:
            return ph
    return None


def _component_phrase(key: str, cell: ScoredCell) -> str | None:
    s = cell.snap
    if key == "depth":
        d = _cm(s.powder_depth_cm)
        return f"only about {d} cm of loose snow" if d >= 1 else "almost no loose snow"
    if key == "density":
        rho = s.surface_density_kg_m3
        if rho is None or density_word(rho) in ("very light", "light"):
            return None  # never call light snow limiting
        return f"{density_word(rho)} snow (about {_rho(rho)} kg/m³)"
    if key == "wind":
        return "snow packed or stripped by wind"
    if key == "surface":
        return {
            "sun": "a sun crust",
            "melt_freeze": "a melt-freeze crust",
            "rain": "a rain crust",
            "wet": "wet snow",
        }.get(s.top or "none", "sun-warmed snow")
    if key == "layering":
        return "heavy snow on top of light snow"
    if key == "underneath":
        return f"a {_UNDER_SHORT[s.under]} under the snow" if s.under in _UNDER_SHORT else None
    return None


def best_cell(cells: list[ScoredCell]) -> ScoredCell:
    """Highest score; ties go to the higher band, then N, NE, E ..."""
    return max(
        cells,
        key=lambda c: (c.score, BAND_RANK[c.band], -ASPECT_NAMES.index(c.aspect)),
    )


def _good_text(
    where: str, d: int, kind_word: str, new_cm: int | None, past: bool, height: str = ""
) -> str:
    """The good-day headline. ``new_cm`` is the displayed new snow in the 24 hours to 09:00 at
    the best spot's height (None if unknown); ``height`` is ``_height_words`` for that height."""
    verb = "was" if past else "is"
    powder = f"{kind_word} powder"
    if new_cm is None:
        return f"The best snow {verb} on {where}: about {d} cm of {powder}."
    if new_cm < 1:
        has = "had" if past else "still has"
        return f"No new snow{height}. The model {has} about {d} cm of {powder} on {where}."
    lead = f"About {new_cm} cm of new snow{height}"
    if _clearly_more(d, new_cm):
        amounts = f"{lead}, about {d} cm of {powder} in all"
    elif _clearly_more(new_cm, d):
        amounts = f"{lead}, about {d} cm still {powder}"
    else:
        amounts = f"{lead}, {powder}"
    # Naming the height makes one sentence too long, so it becomes two.
    join = ". The" if height else "; the"
    return f"{amounts}{join} best {verb} on {where}."


def _mixed_text(
    where: str, d: int, cls: str, new_cm: int | None, past: bool, height: str = ""
) -> str:
    """The mixed-day headline; same arguments as ``_good_text``."""
    verb = "was" if past else "is"
    phrase = CLASS_PHRASE[cls]
    lead = ""
    amount = f"about {d} cm" if d >= 1 else "almost no loose snow"
    if new_cm is not None and new_cm < 1:
        lead = f"No new snow{height}. "
        if d >= 1:
            amount = f"about {d} cm in the model"
        if cls == "dust_on_crust":
            phrase = "thin snow on a crust"
    elif new_cm is not None:
        lead = f"About {new_cm} cm of new snow{height}. "
        if d >= 1:
            if _clearly_more(d, new_cm):
                amount = f"about {d} cm in all"
            elif _clearly_more(new_cm, d):
                amount = f"about {d} cm still loose"
            else:
                amount = ""
    detail = f"{amount}, {phrase}" if amount else phrase
    return f"Mixed day. {lead}The best snow {verb} on {where} ({detail})."


def day_headline(
    cells: list[ScoredCell],
    kind: str,
    confidence: str,
    p: ModelParams = DEFAULT_PARAMS,
    *,
    new_snow_24h_cm: Mapping[str, float | None] | None = None,
) -> str:
    """One or two plain sentences for the day, from the best cell (spec 8.2).

    ``new_snow_24h_cm`` maps each height to its new snow in the 24 hours to 09:00, so the text
    can say whether the powder it quotes is fresh. The height is named unless it is mid
    mountain. A missing value makes no claim either way.
    """
    b = best_cell(cells)
    past = kind == "past"
    where = f"{ASPECT_LABEL[b.aspect]}-facing slopes, {BAND_LABEL[b.band]}"
    d = _cm(b.snap.powder_depth_cm)
    raw = (new_snow_24h_cm or {}).get(b.band)
    new_cm = None if raw is None or not math.isfinite(raw) else _cm(raw, p)
    height = _height_words(b.band)
    if b.score >= p.headline_good:
        rho = b.snap.surface_density_kg_m3 or 0.0
        kind_word = density_word(rho, p)
        if kind_word == "very light":
            kind_word = "light"  # the headline keeps one word for everything up to 100 kg/m3
        text = _good_text(where, d, kind_word, new_cm, past, height)
        caveat = None
        for k in ("wind", "surface", "layering", "underneath"):
            if getattr(b.comp, k) < p.headline_caveat_below:
                caveat = _component_phrase(k, b)
                if caveat:
                    break
        if caveat:
            text += f" Also in the model: {caveat}."
    elif b.score >= p.headline_mixed:
        text = _mixed_text(where, d, b.cls, new_cm, past, height)
    else:
        ph = _limiting_phrase(b, p, new_cm) or "thin or heavy snow"
        text = f"No good powder: {ph}."
    if confidence == "low":
        text = f"Uncertain forecast. {text}"
    return text


# ---------------------------------------------------------------------------------------
# confidence (D8)


def _handover_precip_mismatch(fc: ResortForecast, snap_h: int, p: ModelParams) -> bool:
    """True if the snapshot is after a model hand-over and the two models' 72 h precipitation
    totals before it differ by more than a factor of 2 (M11). Precipitation is never rescaled."""
    n = len(fc.time_utc)
    src = np.asarray(fc.model_by_hour.get("surface", np.full(n, "")))
    for h in np.nonzero(src[1:] != src[:-1])[0] + 1:
        if snap_h < h:
            continue
        a, b = str(src[h - 1]), str(src[h])
        if a not in fc.precip_by_model_mm or b not in fc.precip_by_model_mm:
            continue
        lo = max(0, h - p.handover_precip_window_h)
        pa = float(np.nansum(fc.precip_by_model_mm[a][lo:h]))
        pb = float(np.nansum(fc.precip_by_model_mm[b][lo:h]))
        top, bot = max(pa, pb), min(pa, pb)
        if top >= p.conf_precip_small_mm and top > p.handover_precip_ratio * bot:
            return True
    return False


def day_confidence(
    fc: ResortForecast,
    res: ResortMet,
    mid: BandMet,
    snap_h: int,
    kind: str,
    p: ModelParams = DEFAULT_PARAMS,
    *,
    data_gap_hours: int = 0,
) -> str:
    """low / medium / high from lead time and the agreement of the two models (spec 8.3).

    ``data_gap_hours`` is the largest number of gap hours (no information) any of the day's 24
    cells has seen since the oldest snow that still counts for its score (``CellSnapshot.
    data_gap_hours``); more than 0 forces ``low``. Past days never exceed ``conf_past_cap``.
    """
    n = len(fc.time_utc)
    lo, hi = max(0, snap_h - 23), min(n, snap_h + 8)
    win = np.arange(lo, hi)
    # lead time
    if kind == "past":
        lead_pts = p.conf_past_points
    else:
        snap_t = fc.time_utc[snap_h].astype("datetime64[s]").astype("int64")
        fetched = int(fc.fetched_at.astimezone(UTC).timestamp())
        lead_h = max(0.0, (snap_t - fetched) / 3600.0)
        lead_pts = p.conf_lead_far_points
        for limit, pts in p.conf_lead_points:
            if lead_h <= limit:
                lead_pts = pts
                break
    gap = bool((~res.valid[win]).any()) or data_gap_hours > 0
    fallback = mid.profile_fallback is not None and bool(mid.profile_fallback[win].any())
    # Precipitation that was substituted from other models (an artefact day in the
    # primary model) is weaker evidence: the day is never better than low confidence.
    if _handover_precip_mismatch(fc, snap_h, p) or fc.has_substituted_precip(lo, hi):
        return "low"

    models = [m for m, a in fc.precip_by_model_mm.items() if np.isfinite(a[win]).any()]
    ifs = [m for m in models if m.startswith("ecmwf")]
    hires = [m for m in models if not m.startswith("ecmwf")]
    single = not (ifs and hires)
    agree = 0
    if not single:
        m1, m2 = hires[0], ifs[0]
        a1, a2 = fc.precip_by_model_mm[m1][win], fc.precip_by_model_mm[m2][win]
        both = np.isfinite(a1) & np.isfinite(a2)
        p1, p2 = float(a1[both].sum()), float(a2[both].sum())
        top = max(p1, p2)
        if top < p.conf_precip_small_mm or abs(p1 - p2) / top <= p.conf_precip_good:
            pp = 1
        elif abs(p1 - p2) / top <= p.conf_precip_ok:
            pp = 0
        else:
            pp = -1
        # temperatures reduced to the mid band with a fixed lapse rate
        wet_h = np.isfinite(mid.precip_mm[win]) & (mid.precip_mm[win] >= p.rsl_min_precip_mm)
        z = mid.height_m
        lapse = p.conf_lapse_k_per_km / 1000.0
        t1 = fc.temp_by_model_c.get(m1)
        t2 = fc.temp_by_model_c.get(m2)
        dt = 0.0
        if t1 is not None and t2 is not None:
            r1 = t1[win] - lapse * (z - fc.grid_elevation_m.get(m1, z))
            r2 = t2[win] - lapse * (z - fc.grid_elevation_m.get(m2, z))
            ok = wet_h & np.isfinite(r1) & np.isfinite(r2)
            if ok.any():
                dt = float(np.abs(r1 - r2)[ok].max())
        crit = bool((wet_h & (np.abs(mid.temp_c[win]) <= p.conf_t_critical_c)).any())
        if (not crit) or dt <= p.conf_dt_good_k:
            tp = 1
        elif crit and dt > p.conf_dt_bad_k:
            tp = -1
        else:
            tp = 0
        phase = wet_h & (np.abs(mid.snow_fraction[win] - mid.jennings_p[win]) > p.conf_phase_diff)
        if int(phase.sum()) >= p.conf_phase_hours:
            tp = -1
        agree = pp + tp
    total = lead_pts + agree
    if gap:
        return "low"
    level = (
        "high" if total >= p.conf_high_sum else "medium" if total >= p.conf_medium_sum else "low"
    )
    if single and level == "high":
        level = "medium"
    if fallback and level == "high":  # hours rebuilt from the 2 m values and a standard lapse
        level = "medium"
    order = ("low", "medium", "high")
    if kind == "past" and order.index(level) > order.index(p.conf_past_cap):
        level = p.conf_past_cap
    return level
