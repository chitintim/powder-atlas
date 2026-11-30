"""The sentences (spec 09). Each rule returns a ``Line`` or ``None``; nothing here raises on
missing data and nothing here touches the score.

Wording rules: plain words, "about" with every number, no claim that a wind direction is good
for a named resort, nothing about avalanches, none of the words that 02 section 8 bans.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .stats import LevelStats, Window

MAX_LINES = 3
PRECIP_MIN_MM = 1.0  # rules other than the wind sentence and foehn need this much in the window
MOIST_RH_PCT = 70.0  # mean RH 850-700 hPa for the moist regimes (guess, used only to word text)
REGIME_MIN_MS = 8.0  # minimum 700 hPa speed to name a regime (guess)

# Japan: JMA Fukuoka briefing (Watanabe 2024-12-03), research 08 A5 (VERIFIED, agency slides).
JMA_T850_TIERS = (
    (-12.0, "heavy snow on the plains, if moisture is plentiful"),
    (-9.0, "heavy snow in the mountains, if moisture is plentiful"),
    (-6.0, "snow rather than rain near sea level"),
)
JMA_TRIPLE = {500: -30.0, 700: -20.0, 850: -10.0}
SEA_EFFECT_T850_C = -6.0  # the first JMA tier
SEA_EFFECT_SECTOR = (247.5, 22.5)  # the west, north-west and north points of the 8-point rose
# Veals et al. 2019 wind bins at 290 degrees, 8.8 / 11.5-13.6 / 16.4 m/s, as km/h to 5 km/h
INLAND_BINS_TEXT = "about 30 km/h or less, 40 to 50 km/h and 60 km/h or more"

# France
NW_SECTOR = (292.5, 337.5)  # the north-west point of the 8-point compass
ATLANTIC_SECTOR = (202.5, 292.5)  # south-south-west to west-north-west
EAST_SECTOR = (67.5, 157.5)  # the east and south-east points
FOEHN_SECTOR = (160.0, 230.0)  # research 08 E8 (guess)
FOEHN_MIN_MS = 15.0  # research 08 E8 (guess)
FOEHN_MAX_RH_PCT = 60.0  # research 08 E8 (guess)
RETOUR_MASSIFS = frozenset({"Haute-Tarentaise", "Haute-Maurienne"})
RAIN_SNOW_BELOW_FL_M = (200, 400)  # Meteo-France rule of thumb, research 08 B1
RAIN_SNOW_NEAR_MARGIN_M = 100

SRC_JMA = "JMA Fukuoka briefing, Watanabe 2024-12-03"
SRC_SEA = "Steenburgh & Nakai 2020, BAMS 101(1)"
SRC_VEALS = "Veals et al. 2019, as described in Steenburgh & Nakai 2020"
SRC_MF = "Météo-France, La limite pluie-neige"
SRC_RETOUR = "skipass.com explainer (not re-read in full); thresholds are our guess"
SRC_REGIME = "French forecasting vocabulary (not verified); the wind sector is our compass cut"
SRC_FOEHN = "thresholds are our guess (research 08 E8)"
SRC_UTAH = "Alcott et al. 2012, Wea. Forecasting 27"

# Every rule: key -> (basis, source). A test checks each emitted line against this table.
RULES: dict[str, tuple[str, str | None]] = {
    "wind": ("description", None),
    "sea_effect": ("description", f"{SRC_SEA}; {SRC_JMA}"),
    "jma_t850": ("rule", SRC_JMA),
    "jma_triple": ("rule", SRC_JMA),
    "inland_wind": ("description", SRC_VEALS),
    "fr_nw": ("description", SRC_REGIME),
    "fr_atlantic": ("description", SRC_REGIME),
    "fr_retour": ("description", SRC_RETOUR),
    "fr_foehn": ("description", SRC_FOEHN),
    "fr_rain_snow": ("rule", SRC_MF),
    "us_nw": ("description", SRC_UTAH),
    "trend": ("description", None),
}

PRIORITY = {
    "JP": ["sea_effect", "jma_t850", "jma_triple", "inland_wind", "trend"],
    "FR": ["fr_retour", "fr_nw", "fr_atlantic", "fr_rain_snow", "fr_foehn", "trend"],
    "US": ["us_nw", "trend"],
}

JP_REGIONS = frozenset({"hokkaido", "tohoku", "niigata-nagano"})
INLAND_REGIONS = frozenset({"niigata-nagano"})  # the Hokuriku studies; not tested elsewhere


@dataclass(frozen=True)
class Line:
    key: str
    text: str
    basis: str
    source: str | None


@dataclass(frozen=True)
class Inputs:
    region: str  # registry region
    massif: str | None  # Meteo-France massif name from avalanche_regions.json (France)
    past: bool  # True: the window is over; False: it is forecast
    w24: Window
    wlift: Window | None = None
    freezing_level_m: float | None = None  # the day's value from bands_summary
    band_elev_m: dict[str, float] = field(default_factory=dict)


# ---------------------------------------------------------------------------------------
# formatting

_POINTS16 = (
    "north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east",
    "south-east", "south-south-east", "south", "south-south-west", "south-west",
    "west-south-west", "west", "west-north-west", "north-west", "north-north-west",
)  # fmt: skip


def compass(deg: float, points: int = 8) -> str:
    """Compass word of a direction (wind FROM) on an 8- or 16-point rose."""
    if points not in (8, 16):
        raise ValueError("points must be 8 or 16")
    step = 360.0 / points
    k = int(math.floor((deg % 360.0) / step + 0.5)) % points
    return _POINTS16[k * (16 // points)]


def round_to(x: float, step: float) -> int:
    return int(step * math.floor(x / step + 0.5))


def temp(t: float) -> str:
    return f"{round_to(t, 1)} °C"


def kmh(x: float) -> int:
    return round_to(x, 5)


def metres(x: float) -> str:
    return f"{round_to(x, 100):,} m"


def in_sector(deg: float | None, sector: tuple[float, float]) -> bool:
    return deg is not None and sector[0] <= deg % 360.0 < sector[1]


def _be(past: bool, plural: bool = False) -> str:
    if not past:
        return "will be"
    return "were" if plural else "was"


def _line(key: str, text: str) -> Line:
    basis, source = RULES[key]
    return Line(key, text, basis, source)


# ---------------------------------------------------------------------------------------
# helpers on windows


def active_window(i: Inputs) -> Window:
    """The 24 h before the snapshot, or the lift-hours window if only that one has precipitation."""
    if _wet(i.w24):
        return i.w24
    if i.wlift is not None and _wet(i.wlift):
        return i.wlift
    return i.w24


def _wet(w: Window) -> bool:
    return w.precip_mm is not None and w.precip_mm >= PRECIP_MIN_MM


def steering(w: Window) -> LevelStats | None:
    """850 hPa, or 700 hPa when 850 is below the model ground or has no wind."""
    for lv in (850, 700):
        s = w.levels[lv]
        if s.wind_kmh is not None:
            return s
    return None


def _speed_ms(s: LevelStats) -> float:
    return (s.wind_kmh or 0.0) / 3.6


# ---------------------------------------------------------------------------------------
# rules


def wind_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = steering(w)
    if s is None or s.wind_kmh is None or s.height_m is None:
        return None
    lead = "During lift hours, winds" if w.label == "lifts" else "Winds"
    where = f"{lead} at about {metres(s.height_m)} ({s.level_hpa} hPa)"
    v = kmh(s.wind_kmh)
    if v == 0:
        text = f"{where} {_be(i.past, True)} nearly calm."
    elif s.wind_dir_deg is None:
        text = f"{where} {_be(i.past, True)} variable in direction, about {v} km/h on average."
    else:
        text = f"{where} {_be(i.past, True)} from the {compass(s.wind_dir_deg)} at about {v} km/h."
    return _line("wind", text)


def _sea_effect_ok(w: Window) -> LevelStats | None:
    s = w.levels[850]
    if not _wet(w) or s.wind_dir_deg is None or s.t_mean_c is None:
        return None
    if not (s.wind_dir_deg >= SEA_EFFECT_SECTOR[0] or s.wind_dir_deg < SEA_EFFECT_SECTOR[1]):
        return None
    return s if round_to(s.t_mean_c, 1) <= SEA_EFFECT_T850_C else None


def sea_effect_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = _sea_effect_ok(w)
    if s is None or s.t_mean_c is None:
        return None
    return _line(
        "sea_effect",
        f"That {_be(i.past)} cold air crossing the Sea of Japan (about {temp(s.t_mean_c)} at "
        f"850 hPa), the usual sea-effect set-up.",
    )


def jma_t850_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = w.levels[850]
    if not _wet(w) or s.t_mean_c is None or s.height_m is None:
        return None
    for thr, what in JMA_T850_TIERS:
        if round_to(s.t_mean_c, 1) <= thr:
            return _line(
                "jma_t850",
                f"By the rule of thumb Japanese forecasters use, air of {thr:.0f} °C or colder "
                f"at 850 hPa (about {metres(s.height_m)}) is the guide level for {what}; "
                f"the air there {_be(i.past)} about {temp(s.t_mean_c)}.",
            )
    return None


def jma_triple_line(i: Inputs) -> Line | None:
    w = active_window(i)
    if _sea_effect_ok(w) is None:
        return None  # the guide is for a winter-monsoon pattern: use the same flow test
    vals = {}
    for lv, thr in JMA_TRIPLE.items():
        t = w.levels[lv].t_mean_c
        if t is None or round_to(t, 1) > thr:
            return None
        vals[lv] = t
    return _line(
        "jma_triple",
        "By the rule of thumb Japanese forecasters use, a winter-monsoon pattern with "
        "-30 °C or colder at 500 hPa, -20 °C or colder at 700 hPa and -10 °C or colder at "
        f"850 hPa is a rough guide to heavy snow; all three {_be(i.past, True)} met (about "
        f"{round_to(vals[500], 1)}, {round_to(vals[700], 1)} and {round_to(vals[850], 1)} °C).",
    )


def inland_wind_line(i: Inputs) -> Line | None:
    if i.region not in INLAND_REGIONS:
        return None
    w = active_window(i)
    if _sea_effect_ok(w) is None:
        return None
    speeds = [w.levels[lv].wind_kmh for lv in (925, 850) if w.levels[lv].wind_kmh is not None]
    if not speeds:
        return None
    used = [lv for lv in (925, 850) if w.levels[lv].wind_kmh is not None]
    span = f"{used[0]}-{used[-1]} hPa" if len(used) > 1 else f"{used[0]} hPa"
    return _line(
        "inland_wind",
        "In studies of Japan's Hokuriku coast, with the wind from about 290 degrees, stronger "
        f"low-level winds ({INLAND_BINS_TEXT}) tended to carry more of the sea-effect snow "
        f"further inland, onto the mountains; the {span} wind here {_be(i.past)} about "
        f"{kmh(sum(speeds) / len(speeds))} km/h.",
    )


def _moist(w: Window) -> bool:
    return w.mean_rh_850_700_pct is not None and w.mean_rh_850_700_pct >= MOIST_RH_PCT


def _regime_flow(i: Inputs) -> tuple[Window, LevelStats] | None:
    w = active_window(i)
    s = w.levels[700]
    if not _wet(w) or not _moist(w) or s.wind_dir_deg is None or s.wind_kmh is None:
        return None
    if _speed_ms(s) < REGIME_MIN_MS:
        return None
    return w, s


def fr_nw_line(i: Inputs) -> Line | None:
    f = _regime_flow(i)
    if f is None or not in_sector(f[1].wind_dir_deg, NW_SECTOR):
        return None
    return _line(
        "fr_nw",
        f"The flow at 700 hPa {_be(i.past)} from the north-west with moist air, the pattern "
        "French forecasters call a 'régime de nord-ouest'.",
    )


def fr_atlantic_line(i: Inputs) -> Line | None:
    f = _regime_flow(i)
    if f is None or i.freezing_level_m is None:
        return None
    s = f[1]
    if not in_sector(s.wind_dir_deg, ATLANTIC_SECTOR) or s.wind_dir_deg is None:
        return None
    be = _be(i.past)
    return _line(
        "fr_atlantic",
        f"The flow at 700 hPa {be} Atlantic westerly to south-westerly (from the "
        f"{compass(s.wind_dir_deg)}), and the freezing level {be} about "
        f"{metres(i.freezing_level_m)} on the day.",
    )


def fr_retour_line(i: Inputs) -> Line | None:
    if i.massif not in RETOUR_MASSIFS:
        return None
    f = _regime_flow(i)
    if f is None or f[1].wind_dir_deg is None or f[1].wind_kmh is None:
        return None
    s = f[1]
    if not in_sector(s.wind_dir_deg, EAST_SECTOR):
        return None
    return _line(
        "fr_retour",
        f"The flow at 700 hPa {_be(i.past)} from the {compass(s.wind_dir_deg)} at about "
        f"{kmh(s.wind_kmh)} km/h with precipitation, so it resembles the easterly set-up called "
        "a 'retour d'est'; that usually needs a low over the western Mediterranean as well, "
        "which this point forecast cannot show.",
    )


def fr_foehn_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = w.levels[700]
    rh = w.mean_rh_850_700_pct
    if s.wind_dir_deg is None or s.wind_kmh is None or rh is None or s.t_mean_c is None:
        return None
    if not (FOEHN_SECTOR[0] <= s.wind_dir_deg <= FOEHN_SECTOR[1]):
        return None
    if _speed_ms(s) < FOEHN_MIN_MS or rh >= FOEHN_MAX_RH_PCT:
        return None
    return _line(
        "fr_foehn",
        f"Strong southerly flow aloft with dry air (700 hPa: from the {compass(s.wind_dir_deg)} "
        f"at about {kmh(s.wind_kmh)} km/h, humidity about {round_to(rh, 5)} %), the kind of "
        "set-up that goes with foehn, a warm, dry wind on the lee side of the mountains.",
    )


def fr_rain_snow_line(i: Inputs) -> Line | None:
    w = active_window(i)
    if not _wet(w) or i.freezing_level_m is None or not i.band_elev_m:
        return None
    fl = round_to(i.freezing_level_m, 100)
    lo, hi = fl - RAIN_SNOW_BELOW_FL_M[1], fl - RAIN_SNOW_BELOW_FL_M[0]
    near = [
        b
        for b in ("base", "mid", "top")
        if b in i.band_elev_m
        and lo - RAIN_SNOW_NEAR_MARGIN_M <= i.band_elev_m[b] <= hi + RAIN_SNOW_NEAR_MARGIN_M
    ]
    if not near:
        return None
    noun = "bands" if len(near) > 1 else "band"
    heights = " and ".join(metres(i.band_elev_m[b]) for b in near)
    where = f"{' and '.join(near)} {noun} (about {heights})"
    return _line(
        "fr_rain_snow",
        "Météo-France's rule of thumb puts the rain-snow limit 200 to 400 m below the "
        f"freezing level. The freezing level {_be(i.past)} about {fl:,} m, so by that rule the "
        f"limit {_be(i.past)} roughly {lo:,} to {hi:,} m, close to the {where}.",
    )


def us_nw_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = w.levels[700]
    if not _wet(w) or s.wind_dir_deg is None or s.wind_kmh is None:
        return None
    if _speed_ms(s) < REGIME_MIN_MS or not in_sector(s.wind_dir_deg, NW_SECTOR):
        return None
    return _line(
        "us_nw",
        f"The flow at 700 hPa {_be(i.past)} from the north-west, across the Great Salt Lake "
        "towards the Wasatch; any lake-effect snow depends on the lake's temperature, which "
        "we do not use.",
    )


def trend_line(i: Inputs) -> Line | None:
    w = active_window(i)
    t = w.trend
    if t is None:
        return None
    j = w.levels[t.level_hpa]
    if j.height_m is None:
        return None
    return _line(
        "trend",
        f"At about {metres(j.height_m)} ({t.level_hpa} hPa) the air {_be(i.past)} turning "
        f"{t.kind} through the precipitation, from about {temp(t.first_c)} early to about "
        f"{temp(t.last_c)} late.",
    )


RULE_FUNCS = {
    "sea_effect": sea_effect_line,
    "jma_t850": jma_t850_line,
    "jma_triple": jma_triple_line,
    "inland_wind": inland_wind_line,
    "fr_nw": fr_nw_line,
    "fr_atlantic": fr_atlantic_line,
    "fr_retour": fr_retour_line,
    "fr_foehn": fr_foehn_line,
    "fr_rain_snow": fr_rain_snow_line,
    "us_nw": us_nw_line,
    "trend": trend_line,
}


def group_of(region: str) -> str | None:
    if region in JP_REGIONS:
        return "JP"
    if region == "french-alps":
        return "FR"
    if region == "benchmark-us":
        return "US"
    return None


def compose(i: Inputs) -> list[Line]:
    """The day's lines: the wind sentence first, then the rules in priority order; at most 3."""
    out: list[Line] = []
    wl = wind_line(i)
    if wl is not None:
        out.append(wl)
    g = group_of(i.region)
    for key in PRIORITY.get(g or "", []):
        if len(out) >= MAX_LINES:
            break
        ln = RULE_FUNCS[key](i)
        if ln is not None:
            out.append(ln)
    return out[:MAX_LINES]
