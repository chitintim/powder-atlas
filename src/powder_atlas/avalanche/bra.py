"""Find and parse Météo-France BRA XML bulletins from the data.gouv.fr file tree.

Source tree (Licence Ouverte 2.0, no key):
``https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{Y}/{M}/{D}/xml/{Massif}_{stamp}.xml``
Numbers are copied as published. Texts are French and unchanged.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta
from urllib.parse import unquote
from zoneinfo import ZoneInfo

from .http import get_text
from .models import (
    ASPECTS,
    Bulletin,
    Danger,
    Evolution,
    NewSnow,
    NewSnowDay,
    SnowDepth,
    SnowDepthLevel,
    TextBlock,
    Weather,
    WeatherStep,
)

BRA_ROOT = "https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA"
PARIS = ZoneInfo("Europe/Paris")
LISTING_MAX_AGE_S = 3600
FILE_RE = re.compile(r'href="([^"]+\.xml)"')


# ---------- parsing ----------


def _int(v: str | None) -> int | None:
    if v is None or v.strip() == "":
        return None
    try:
        return int(float(v))
    except ValueError:
        return None


def _num(v: str | None) -> float | None:
    if v is None or v.strip() == "":
        return None
    try:
        f = float(v)
    except ValueError:
        return None
    return int(f) if f == int(f) else f


def _level(v: str | None) -> int | None:
    n = _int(v)
    return n if n is not None and 1 <= n <= 5 else None


class BulletinParseError(ValueError):
    """The bulletin cannot be read safely. The resort falls back to the official link."""


def _strict_level(v: str | None, what: str) -> int:
    """A danger level that must be an integer 1-5 exactly as published, else an error."""
    try:
        n = int(v.strip()) if v is not None else None
    except ValueError:
        n = None
    if n is None or not 1 <= n <= 5:
        raise BulletinParseError(f"{what} is not an integer 1-5: {v!r}")
    return n


def _dt(v: str | None) -> datetime | None:
    """Parse a bulletin time. A published UTC offset is converted, none means Paris local."""
    if not v:
        return None
    dt = datetime.fromisoformat(v)
    if dt.tzinfo is not None:
        return dt.astimezone(PARIS)
    return dt.replace(tzinfo=PARIS)


def _text(el: ET.Element | None) -> str | None:
    if el is None or el.text is None:
        return None
    t = el.text.strip()
    return t or None


def _parse_danger(root: ET.Element) -> Danger:
    """Danger block, fail closed: any doubt about the rating raises BulletinParseError.

    The published maximum (RISQUEMAXI) must be an integer 1-5, the elevation rows must be
    complete, and the maximum must equal the highest level in the rows and the evolutions.
    Never a partial rating.
    """
    r = root.find("CARTOUCHERISQUE/RISQUE")
    if r is None:
        raise BulletinParseError("no RISQUE block in the bulletin")
    published_max = _strict_level(r.get("RISQUEMAXI"), "RISQUEMAXI")
    alt_raw = (r.get("ALTITUDE") or "").strip()
    rows: list[dict[str, int]] = []
    if alt_raw:
        alt = _int(alt_raw)
        if alt is None or alt <= 0:
            raise BulletinParseError(f"ALTITUDE is not a height in metres: {alt_raw!r}")
        rows.append({"above_m": alt, "level": _strict_level(r.get("RISQUE2"), "RISQUE2")})
        rows.append({"below_m": alt, "level": _strict_level(r.get("RISQUE1"), "RISQUE1")})
    else:
        if (r.get("RISQUE2") or "").strip():
            raise BulletinParseError("RISQUE2 given without ALTITUDE")
        rows.append({"level": _strict_level(r.get("RISQUE1"), "RISQUE1")})
    alt = _int(alt_raw) if alt_raw else None
    levels = [row["level"] for row in rows]
    evo: list[Evolution] = []
    for n, zone in (("1", "below"), ("2", "above")):
        raw = (r.get(f"EVOLURISQUE{n}") or "").strip()
        if raw:
            ev = _strict_level(raw, f"EVOLURISQUE{n}")
            levels.append(ev)
            evo.append(
                Evolution(
                    zone=zone,  # type: ignore[arg-type]
                    altitude_m=alt,
                    loc=(r.get(f"LOC{n}") or None),
                    evolurisque=ev,
                )
            )
    if published_max != max(levels):
        raise BulletinParseError(
            f"RISQUEMAXI {published_max} differs from the highest level {max(levels)} "
            "in the elevation rows"
        )
    tend = None
    j2, j2d = _level(r.get("RISQUEMAXIJ2")), r.get("DATE_RISQUE_J2")
    if j2 is not None:
        tend = {"max": j2}
        if j2d:
            tend["date"] = j2d[:10]
    return Danger(
        max=published_max,
        by_elevation=rows,
        evolution=evo or None,
        comment_fr=(r.get("COMMENTAIRE") or None),
        tendency_next_day=tend,
    )


def _parse_texts(root: ET.Element) -> list[TextBlock]:
    """French blocks, verbatim. Titles are the bulletin's own where it has one.

    Where the XML has no title, a short French label names the block.
    """
    out: list[TextBlock] = []

    def add(title: str | None, body: str | None) -> None:
        if body:
            out.append(TextBlock(title=title, body=body))

    add("Résumé", _text(root.find("CARTOUCHERISQUE/RESUME")))
    stab_title = _text(root.find("STABILITE/TITRE"))
    stab = _text(root.find("STABILITE/TEXTESANSTITRE"))
    if stab is None:
        stab = _text(root.find("STABILITE/TEXTE"))
    add(stab_title or "Stabilité du manteau neigeux", stab)
    add("Qualité de la neige", _text(root.find("QUALITE/TEXTE")))
    add(
        _text(root.find("CARTOUCHERISQUE/RisqueJ2")) or "Tendance",
        _text(root.find("CARTOUCHERISQUE/CommentaireRisqueJ2")),
    )
    add("Météo", _text(root.find("METEO/COMMENTAIRE")))
    add("Avis", _text(root.find("CARTOUCHERISQUE/AVIS")))
    add("Vigilance", _text(root.find("CARTOUCHERISQUE/VIGILANCE")))
    return out


def _parse_snow_depth(root: ET.Element) -> SnowDepth | None:
    e = root.find("ENNEIGEMENT")
    if e is None:
        return None
    levels = [
        SnowDepthLevel(altitude_m=a, north_cm=_num(n.get("N")), south_cm=_num(n.get("S")))
        for n in e.findall("NIVEAU")
        if (a := _int(n.get("ALTI"))) is not None
    ]
    d = e.get("DATE")
    return SnowDepth(
        date=d[:10] if d else None,
        limit_south_m=_int(e.get("LimiteSud")),
        limit_north_m=_int(e.get("LimiteNord")),
        levels=levels,
    )


def _parse_new_snow(root: ET.Element) -> NewSnow | None:
    e = root.find("NEIGEFRAICHE")
    if e is None:
        return None
    days = [
        NewSnowDay(
            date=d.get("DATE", "")[:10],
            min_cm=_num(d.get("SS24Min")),
            max_cm=_num(d.get("SS24Max")),
            rain_mm=_num(d.get("RR24")),
        )
        for d in e.findall("NEIGE24H")
    ]
    return NewSnow(altitude_m=_int(e.get("ALTITUDESS")), days=days)


def _parse_weather(root: ET.Element) -> Weather | None:
    e = root.find("METEO")
    if e is None:
        return None
    alts = [a for a in (_int(e.get("ALTITUDEVENT1")), _int(e.get("ALTITUDEVENT2"))) if a]

    def none_if_neg(v: int | None) -> int | None:
        return None if v is None or v < 0 else v

    steps = [
        WeatherStep(
            date=s.get("DATE", ""),
            wind1_kmh=_num(s.get("FF1")),
            wind1_dir=s.get("DD1") or None,
            wind2_kmh=_num(s.get("FF2")),
            wind2_dir=s.get("DD2") or None,
            freezing_level_m=none_if_neg(_int(s.get("ISO0"))),
            rain_snow_limit_m=none_if_neg(_int(s.get("PLUIENEIGE"))),
        )
        for s in e.findall("ECHEANCE")
    ]
    return Weather(wind_altitudes_m=alts, steps=steps)


def parse_bra(xml_text: str, source_file: str) -> Bulletin:
    """Parse one BRA XML document."""
    try:
        root = ET.fromstring(xml_text.encode("utf-8") if xml_text.startswith("<?xml") else xml_text)
        issued = _dt(root.get("DATEBULLETIN"))
        ends = [
            _dt(root.get("DATEECHEANCE")),
            _dt(root.get("DATEVALIDITE")),
            _dt(_text(root.find("DateValidite"))),
        ]
    except (ET.ParseError, ValueError) as exc:
        raise BulletinParseError(f"{source_file}: unreadable bulletin: {exc}") from exc
    present = [e for e in ends if e is not None]
    if issued is None or not present:
        raise BulletinParseError(f"{source_file}: missing issue or validity time")
    until = min(present)  # a safety expiry: the earliest published end wins
    try:
        danger = _parse_danger(root)
    except BulletinParseError as exc:
        raise BulletinParseError(f"{source_file}: {exc}") from exc
    pente = root.find("CARTOUCHERISQUE/PENTE")
    flagged = None
    if pente is not None:
        flagged = [a for a in ASPECTS if (pente.get(a) or "").lower() == "true"]
    amend = root.get("AMENDEMENT")
    return Bulletin(
        massif_id=_int(root.get("ID")),
        massif_name=root.get("MASSIF", ""),
        issued_at=issued,
        valid_from=issued,
        valid_until=until,
        amended=None if amend is None else amend.lower() == "true",
        danger=danger,
        aspects_flagged=flagged,
        aspects_comment_fr=(pente.get("COMMENTAIRE") or None) if pente is not None else None,
        texts_fr=_parse_texts(root),
        snow_depth=_parse_snow_depth(root),
        new_snow=_parse_new_snow(root),
        weather=_parse_weather(root),
        source_file=source_file,
    )


# ---------- locating the newest file per massif ----------


def _hrefs(listing: str) -> list[str]:
    return re.findall(r'href="([^"]+)"', listing)


def list_days(year: int, month: int, *, offline: bool) -> list[date]:
    """Day folders present in a month folder, newest first."""
    url = f"{BRA_ROOT}/{year:04d}/{month:02d}/"
    text = get_text(url, offline=offline, suffix=".html", max_age_s=LISTING_MAX_AGE_S)
    if not text:
        return []
    days = {
        date(year, month, int(m.group(1)))
        for h in _hrefs(text)
        if (m := re.search(rf"/{year:04d}/{month:02d}/(\d\d)/$", h))
    }
    return sorted(days, reverse=True)


def list_day_files(day: date, *, offline: bool) -> dict[str, tuple[str, str]]:
    """{massif name: (stamp, url)} for one day's xml folder; newest stamp wins."""
    url = f"{BRA_ROOT}/{day:%Y/%m/%d}/xml/"
    text = get_text(url, offline=offline, suffix=".html", max_age_s=LISTING_MAX_AGE_S)
    out: dict[str, tuple[str, str]] = {}
    if not text:
        return out
    for href in FILE_RE.findall(text):
        m = re.search(r"/([^/]+)_(\d{14})\.xml$", unquote(href))
        if not m:
            continue
        name, stamp = m.group(1), m.group(2)
        full = href if href.startswith("http") else "https://files.data.gouv.fr" + href
        if name not in out or stamp > out[name][0]:
            out[name] = (stamp, full)
    return out


def norm_name(name: str) -> str:
    """Compare massif names across sources (accents, hyphens, spaces ignored)."""
    import unicodedata

    s = unicodedata.normalize("NFKD", name)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", s.lower())


def find_latest(
    massif_names: list[str], today: date, *, offline: bool, max_days: int = 5
) -> tuple[dict[str, str], date | None]:
    """Newest XML url per massif, looking back at most ``max_days`` days from ``today``.

    Each month and day folder is listed once, newest day first, and the walk stops as soon
    as every massif is found. Returns ({massif name: url}, oldest day covered). Massifs with
    nothing in the window are missing from the result; the second value is then the first
    day of the window, so "looked back to" is honest.
    """
    wanted = {norm_name(n): n for n in massif_names}
    found: dict[str, str] = {}
    oldest: date | None = None
    cutoff = today - timedelta(days=max_days)
    y, m = today.year, today.month
    while date(y, m, 1) + timedelta(days=31) > cutoff and len(found) < len(wanted):
        for day in list_days(y, m, offline=offline):
            if day > today:
                continue
            if day < cutoff:
                return found, (cutoff if len(found) < len(wanted) else oldest)
            oldest = day
            files = list_day_files(day, offline=offline)
            for name, (_stamp, url) in files.items():
                key = norm_name(name)
                if key in wanted and wanted[key] not in found:
                    found[wanted[key]] = url
            if len(found) == len(wanted):
                break
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return found, (cutoff if len(found) < len(wanted) else oldest)


def fetch_bulletin(url: str, *, offline: bool) -> Bulletin:
    text = get_text(url, offline=offline, suffix=".xml")
    if text is None:
        raise FileNotFoundError(url)
    return parse_bra(text, url)
