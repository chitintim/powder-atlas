"""Write one small JSON per resort to web/public/data/avalanche/{resort_id}.json."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from .models import (
    Bulletin,
    BulletinOut,
    RegionAssignment,
    RegionRef,
    ResortAvalanche,
)
from .status import bulletin_status

OUT_DIR = Path(__file__).resolve().parents[3] / "web" / "public" / "data" / "avalanche"
DISCLAIMER = (
    "Avalanche information is context only. It is not advice on whether to go. "
    "Always read the full official bulletin."
)
MF_LICENCE = "Licence Ouverte 2.0"
MF_ATTRIBUTION = "Source: Météo-France — Bulletin d'estimation du risque d'avalanche"
MF_LABEL = "Read today's bulletin at Météo-France"
NO_BULLETIN_MSG = (
    "We have no avalanche bulletin source for this area. That is not a sign of safety. "
    "Check local sources before you go."
)


def _z(now: datetime) -> str:
    return now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _local(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def _fmt(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d %H:%M") + f" (UTC{dt.strftime('%z')[:3]}:{dt.strftime('%z')[3:]})"


def bulletin_out(b: Bulletin, hours_since_expiry: float | None) -> BulletinOut:
    return BulletinOut(
        issued_at=_local(b.issued_at),
        valid_from=_local(b.valid_from),
        valid_until=_local(b.valid_until),
        hours_since_expiry=hours_since_expiry,
        massif_id=b.massif_id,
        amended=b.amended,
        danger=b.danger,
        aspects_flagged=b.aspects_flagged,
        aspects_comment_fr=b.aspects_comment_fr,
        texts_fr=b.texts_fr,
        snow_depth=b.snow_depth,
        new_snow=b.new_snow,
        weather=b.weather,
        source_file=b.source_file,
    )


def build_resort(
    a: RegionAssignment,
    bulletin: Bulletin | None,
    now: datetime,
    *,
    searched_back_to: str | None = None,
    load_failed: bool = False,
) -> ResortAvalanche:
    """Assemble the output for one resort. Status comes only from the validity window."""
    region = RegionRef(id=a.region_id, name=a.region_name)
    base = {
        "schema_version": 1,
        "resort_id": a.resort_id,
        "generated_at": _z(now),
        "provider": a.provider,
        "region": region,
        "official_url": a.official_url,
        "disclaimer": DISCLAIMER,
    }
    if a.provider == "meteo-france":
        base |= {"licence": MF_LICENCE, "attribution": MF_ATTRIBUTION, "official_label": MF_LABEL}
        if bulletin is not None:
            status, hours = bulletin_status(bulletin.valid_until, now)
            if status == "current":
                msg = (
                    f"Official bulletin for {bulletin.massif_name}, issued "
                    f"{_fmt(bulletin.issued_at)}, valid until {_fmt(bulletin.valid_until)}. "
                    "Open the live bulletin for the latest."
                )
            else:
                msg = (
                    f"This is not today's bulletin. The latest one we could load for "
                    f"{bulletin.massif_name} was issued {_fmt(bulletin.issued_at)} and expired "
                    f"{_fmt(bulletin.valid_until)}. Its ratings no longer apply. "
                    "Open today's official bulletin."
                )
            return ResortAvalanche(
                **base, status=status, message=msg, bulletin=bulletin_out(bulletin, hours)
            )
        if load_failed:
            msg = (
                "The open-data bulletin files could not be loaded. "
                "Open the official bulletin at Météo-France."
            )
            return ResortAvalanche(**base, status="link_only", message=msg, bulletin=None)
        since = f" (looked back to {searched_back_to})" if searched_back_to else ""
        msg = (
            f"No bulletin for this massif was found in the open-data files{since}. "
            "Open the official page to see whether one has been published."
        )
        return ResortAvalanche(**base, status="none_in_season", message=msg, bulletin=None)

    base |= {"licence": None, "attribution": None}
    if a.provider == "jan":
        label = f"Open the Japan Avalanche Network page for {a.region_name}"
        msg = (
            f"The Japan Avalanche Network (JAN), a private non-profit, publishes avalanche "
            f"bulletins for the {a.region_name} area in winter. It is not a government "
            "service. We do not copy its content. Check whether a bulletin is current."
        )
        if a.confidence != "high":
            msg += " This resort may be at the edge of, or outside, the area."
        return ResortAvalanche(
            **base, status="link_only", official_label=label, message=msg, bulletin=None
        )
    if a.official_url:
        label = "Open the forecast at the Utah Avalanche Center"
        msg = (
            "The Utah Avalanche Center publishes avalanche forecasts for this area. "
            "We do not copy them. Open the official forecast."
        )
        return ResortAvalanche(
            **base, status="link_only", official_label=label, message=msg, bulletin=None
        )
    return ResortAvalanche(
        **base,
        status="no_official_bulletin",
        official_label=None,
        message=NO_BULLETIN_MSG,
        bulletin=None,
    )


def write_resort(doc: ResortAvalanche, out_dir: Path = OUT_DIR) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{doc.resort_id}.json"
    path.write_text(
        json.dumps(doc.model_dump(mode="json"), indent=1, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return path
