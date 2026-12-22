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
PRECIP_MIN_MM = 1.0  # rules other than the wind sentence need this much precipitation in the window
SNOW_MIN_CM = 3.0  # modelled new snow at the mid band the snow-dependent sentences need
HEAVY_SNOW_CM = 10.0  # ... and the "heavy snow" sentences
RAIN_MAX_MM = 1.0  # mid-band rain (band summary) at or above this switches the snow guide off
MOIST_RH_PCT = 70.0  # mean RH 850-700 hPa for the moist regimes (guess, used only to word text)
REGIME_MIN_MS = 8.0  # minimum 700 hPa speed to name a regime (guess)

# Japan: JMA Fukuoka briefing (Watanabe 2024-12-03), research 08 A5 (VERIFIED, agency slides).
# The -12 C "heavy snow on the plains" tier of the briefing is deliberately unused: every
# Japanese resort here is a mountain site (spec 09). The -9 and -6 tiers are worded for mountains.
JMA_SNOW_NOT_RAIN_C = -6.0
JMA_HEAVY_SNOW_C = -9.0
JMA_TRIPLE = {500: -30.0, 700: -20.0, 850: -10.0}
SEA_EFFECT_T850_C = -6.0  # the first JMA tier
SEA_EFFECT_SECTOR = (247.5, 11.25)  # west-south-west to north (the Sea of Japan side)
# Veals et al. 2019 wind bins at 290 degrees, 8.8 / 11.5-13.6 / 16.4 m/s, as km/h to 5 km/h
INLAND_BINS_TEXT = "about 30 km/h or less, 40 to 50 km/h and 60 km/h or more"

# France
NW_SECTOR = (292.5, 337.5)  # the north-west point of the 8-point compass
ATLANTIC_SECTOR = (202.5, 292.5)  # south-south-west to west-north-west
EAST_SECTOR = (67.5, 157.5)  # the east and south-east points
RETOUR_MASSIFS = frozenset({"Haute-Tarentaise", "Haute-Maurienne"})
RAIN_SNOW_BELOW_FL_M = (200, 400)  # Meteo-France rule of thumb, research 08 B1
RAIN_SNOW_NEAR_MARGIN_M = 100
TREND_MAX_START_C = 3.0  # a trend where both ends are at or above this is not quoted

SRC_JMA = "JMA Fukuoka briefing, Watanabe 2024-12-03"
SRC_SEA = "Steenburgh & Nakai 2020"
SRC_VEALS = "Veals et al. 2019, as described in Steenburgh & Nakai 2020"
SRC_MF = "Météo-France, La limite pluie-neige"
SRC_RETOUR = "skipass.com explainer (not re-read in full); thresholds are our guess"
SRC_REGIME = "French forecasting vocabulary (not verified); the wind sector is our compass cut"
SRC_FIELDS = "description of the model's wind and temperature fields"
SRC_UTAH = "Alcott et al. 2012, Wea. Forecasting 27"

# Every rule: key -> (basis, source). A test checks each emitted line against this table.
RULES: dict[str, tuple[str, str | None]] = {
    "wind": ("description", SRC_FIELDS),
    "sea_effect": ("description", f"{SRC_SEA}; {SRC_JMA}"),
    "jma_t850": ("rule", SRC_JMA),
    "jma_triple": ("rule", SRC_JMA),
    "inland_wind": ("description", SRC_VEALS),
    "fr_nw": ("description", SRC_REGIME),
    "fr_atlantic": ("description", SRC_REGIME),
    "fr_retour": ("description", SRC_RETOUR),
    "fr_rain_snow": ("rule", SRC_MF),
    "us_nw": ("description", SRC_UTAH),
    "trend": ("description", SRC_FIELDS),
}

PRIORITY = {
    "JP": ["sea_effect", "jma_t850", "jma_triple", "inland_wind", "trend"],
    "FR": ["fr_retour", "fr_nw", "fr_atlantic", "fr_rain_snow", "trend"],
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
    freezing_level_m: float | None = None  # mean over the same 24 h window as ``w24``
    snow_mid_cm: float | None = None  # new snow, mid band, from the day's bands_summary
    rain_mid_mm: float | None = None  # rain, mid band, from the day's bands_summary
    lifts_past: bool | None = None  # tense of the lift-hours window; None: same as ``past``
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


def aloft(s: LevelStats) -> str:
    """Where a pressure level is, as a height (the pressure itself is not quoted)."""
    if s.height_m is None:
        return f"At the model's {s.level_hpa} hPa pressure level"
    return f"At about {metres(s.height_m)}"


def in_sector(deg: float | None, sector: tuple[float, float]) -> bool:
    return deg is not None and sector[0] <= deg % 360.0 < sector[1]


def _tense(i: Inputs, w: Window) -> bool:
    """True when the sentences about window ``w`` are in the past tense."""
    if w.label == "lifts" and i.lifts_past is not None:
        return i.lifts_past
    return i.past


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


def _snow_at_least(i: Inputs, cm: float) -> bool:
    """The modelled snow gate (same number as the day's bands_summary); unknown means no."""
    return i.snow_mid_cm is not None and round(i.snow_mid_cm, 1) >= cm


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
    past = _tense(i, w)
    lead = "During lift hours, winds" if w.label == "lifts" else "Winds"
    if past and i.past:
        # past days are short-range model output, not measurements
        lead = "In the model, " + lead[0].lower() + lead[1:]
    where = f"{lead} at about {metres(s.height_m)}"
    v = kmh(s.wind_kmh)
    if v == 0:
        text = f"{where} {_be(past, True)} nearly calm."
    elif s.wind_dir_deg is None:
        text = f"{where} {_be(past, True)} variable in direction, about {v} km/h on average."
    else:
        text = f"{where} {_be(past, True)} from the {compass(s.wind_dir_deg)} at about {v} km/h."
    return _line("wind", text)


def _sea_flow(w: Window) -> LevelStats | None:
    """850 hPa stats when the air comes from the Sea-of-Japan side and is cold enough."""
    s = w.levels[850]
    if not _wet(w) or s.wind_dir_deg is None or s.t_mean_c is None:
        return None
    d = s.wind_dir_deg % 360.0
    if not (d >= SEA_EFFECT_SECTOR[0] or d < SEA_EFFECT_SECTOR[1]):
        return None
    return s if round_to(s.t_mean_c, 1) <= JMA_SNOW_NOT_RAIN_C else None


def _sea_effect_ok(i: Inputs, w: Window) -> LevelStats | None:
    """The sea-effect flow test, and at least 3 cm of modelled snow at the mid band."""
    if not _snow_at_least(i, SNOW_MIN_CM):
        return None
    return _sea_flow(w)


def sea_effect_line(i: Inputs) -> Line | None:
    w = active_window(i)
    s = _sea_effect_ok(i, w)
    if s is None or s.t_mean_c is None or s.wind_dir_deg is None:
        return None
    be = _be(_tense(i, w))
    return _line(
        "sea_effect",
        f"{aloft(s)} the air {be} coming from the {compass(s.wind_dir_deg)} at about "
        f"{temp(s.t_mean_c)}. Cold air crossing the Sea of Japan is the usual pattern for "
        "sea-effect snow.",
    )


def jma_t850_line(i: Inputs) -> Line | None:
    """Two statements at mountain resorts, both gated on the snow the model gives the resort."""
    w = active_window(i)
    s = w.levels[850]
    if not _wet(w) or s.t_mean_c is None or s.height_m is None:
        return None
    t = round_to(s.t_mean_c, 1)
    be = _be(_tense(i, w))
    lead = f"{aloft(s)} the air {be} about {temp(s.t_mean_c)}."
    if t <= JMA_HEAVY_SNOW_C and _snow_at_least(i, HEAVY_SNOW_CM):
        return _line(
            "jma_t850",
            f"{lead} That is {JMA_HEAVY_SNOW_C:.0f} °C or colder, the level Japanese "
            "forecasters associate with heavy snow in the mountains.",
        )
    if (
        t <= JMA_SNOW_NOT_RAIN_C
        and _snow_at_least(i, SNOW_MIN_CM)
        and i.rain_mid_mm is not None
        and i.rain_mid_mm < RAIN_MAX_MM
    ):
        return _line(
            "jma_t850",
            f"{lead} That is {JMA_SNOW_NOT_RAIN_C:.0f} °C or colder. By the rule of thumb "
            "Japanese forecasters use, that means snow, not rain, down to low levels.",
        )
    return None


def jma_triple_line(i: Inputs) -> Line | None:
    w = active_window(i)
    if _sea_effect_ok(i, w) is None or not _snow_at_least(i, HEAVY_SNOW_CM):
        return None  # a heavy-snow guide for a winter-monsoon pattern: same flow test + snow
    vals = {}
    for lv, thr in JMA_TRIPLE.items():
        t = w.levels[lv].t_mean_c
        if t is None or round_to(t, 1) > thr:
            return None
        vals[lv] = t
    heights = [w.levels[lv].height_m for lv in (500, 700, 850)]
    if None in heights:
        at = "at the 500, 700 and 850 hPa pressure levels"
    else:
        h5, h7, h8 = (f"{round_to(h, 100):,}" for h in heights if h is not None)
        at = f"at about {h5}, {h7} and {h8} m"
    found = f"{round_to(vals[500], 1)}, {round_to(vals[700], 1)} and {round_to(vals[850], 1)} °C"
    return _line(
        "jma_triple",
        "Japanese forecasters have a rough guide to heavy snow in a winter-monsoon pattern. "
        f"It asks for -30, -20 and -10 °C or colder {at}. "
        f"All three {_be(_tense(i, w), True)} met (about {found}).",
    )


def inland_wind_line(i: Inputs) -> Line | None:
    if i.region not in INLAND_REGIONS:
        return None
    w = active_window(i)
    if _sea_effect_ok(i, w) is None:
        return None
    speeds = [w.levels[lv].wind_kmh for lv in (925, 850) if w.levels[lv].wind_kmh is not None]
    if not speeds:
        return None
    return _line(
        "inland_wind",
        "Studies of Japan's Hokuriku coast compared low-level winds of "
        f"{INLAND_BINS_TEXT}. Stronger winds tended to carry more sea-effect snow inland, "
        f"onto the mountains. The low-level wind here {_be(_tense(i, w))} about "
        f"{kmh(sum(speeds) / len(speeds))} km/h.",
    )


def _moist(w: Window) -> bool:
    return w.mean_rh_850_700_pct is not None and w.mean_rh_850_700_pct >= MOIST_RH_PCT


def _regime_flow(i: Inputs) -> tuple[Window, LevelStats] | None:
    """Moist 700 hPa flow of at least 8 m/s, with 3 cm or more of modelled snow at the mid band."""
    w = active_window(i)
    s = w.levels[700]
    if not _wet(w) or not _moist(w) or s.wind_dir_deg is None or s.wind_kmh is None:
        return None
    if _speed_ms(s) < REGIME_MIN_MS or not _snow_at_least(i, SNOW_MIN_CM):
        return None
    return w, s


def fr_nw_line(i: Inputs) -> Line | None:
    f = _regime_flow(i)
    if f is None or not in_sector(f[1].wind_dir_deg, NW_SECTOR):
        return None
    return _line(
        "fr_nw",
        f"{aloft(f[1])} the air {_be(_tense(i, f[0]))} moist and from the north-west. It is the "
        "kind of north-westerly flow French forecasters call a 'régime de nord-ouest'.",
    )


def fr_atlantic_line(i: Inputs) -> Line | None:
    f = _regime_flow(i)
    if f is None or i.freezing_level_m is None:
        return None
    s = f[1]
    if not in_sector(s.wind_dir_deg, ATLANTIC_SECTOR) or s.wind_dir_deg is None:
        return None
    be = _be(_tense(i, f[0]))
    return _line(
        "fr_atlantic",
        f"{aloft(s)} the air {be} coming from the {compass(s.wind_dir_deg)}. This resembles an "
        f"Atlantic westerly to south-westerly flow. The freezing level {be} about "
        f"{metres(i.freezing_level_m)} on average over the same 24 hours.",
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
        f"{aloft(s)} the air {_be(_tense(i, f[0]))} from the {compass(s.wind_dir_deg)} at "
        f"about {kmh(s.wind_kmh)} km/h, with rain or snow. This resembles the easterly "
        "pattern called a 'retour d'est'. That usually needs a low over the western "
        "Mediterranean too, which this single-point forecast cannot show.",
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
    names = [{"base": "lower", "mid": "mid", "top": "upper"}[b] for b in near]
    if len(names) > 1:
        names = [", ".join(names[:-1]) + f" and {names[-1]}"]
    heights = " and ".join(metres(i.band_elev_m[b]) for b in near)
    where = f"{names[0]} mountain (about {heights})"
    be = _be(_tense(i, w))
    return _line(
        "fr_rain_snow",
        "Météo-France's rule of thumb puts the rain-snow limit 200 to 400 m below the "
        f"freezing level. The freezing level {be} about {fl:,} m on average over the 24 hours. "
        f"By that rule, the limit {be} roughly {lo:,} to {hi:,} m. That is close to the "
        f"{where}, where rain or wet snow is possible.",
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
        f"{aloft(s)} the air {_be(_tense(i, w))} from the north-west, crossing the Great Salt "
        "Lake towards the Wasatch. Any lake-effect snow depends on the lake's temperature, "
        "which we do not use.",
    )


def trend_line(i: Inputs) -> Line | None:
    w = active_window(i)
    t = w.trend
    if t is None or not _wet(w):
        return None
    if min(t.first_c, t.last_c) >= TREND_MAX_START_C:
        return None  # a change between mild temperatures says nothing about snow
    j = w.levels[t.level_hpa]
    if j.height_m is None:
        return None
    return _line(
        "trend",
        f"{aloft(j)} the air {_be(_tense(i, w))} turning {t.kind} through the rain or snow. "
        f"From about {temp(t.first_c)} early to about {temp(t.last_c)} late.",
    )


RULE_FUNCS = {
    "sea_effect": sea_effect_line,
    "jma_t850": jma_t850_line,
    "jma_triple": jma_triple_line,
    "inland_wind": inland_wind_line,
    "fr_nw": fr_nw_line,
    "fr_atlantic": fr_atlantic_line,
    "fr_retour": fr_retour_line,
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
