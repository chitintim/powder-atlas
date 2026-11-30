"""Assemble the final event table: labels + cached Open-Meteo features -> parquet + manifest."""

from __future__ import annotations

import pandas as pd

from powder_atlas.ml import paths
from powder_atlas.ml.build_dataset import all_requests, load_filtered_labels
from powder_atlas.ml.features import aggregate_window, derive_hourly
from powder_atlas.ml.fetch_openmeteo import Budget, parse_hourly
from powder_atlas.ml.httpcache import read_cached
from powder_atlas.ml.manifest import build_manifest, validate_manifest, write_manifest
from powder_atlas.ml.request_plan import RENAME, StationRequests, gsm_cell

FEATURE_SOURCE_SLF = "era5 (surface) + jma_gsm (850-500 hPa)"
FEATURE_SOURCE_SNOTEL = "gfs_global (surface + 850-500 hPa)"


def load_series(plan: StationRequests) -> pd.DataFrame | None:
    """Concatenate every cached range of one plan; None if nothing is cached."""
    frames = []
    for req in plan.requests:
        hit = read_cached(req.api_url, req.params())
        if hit is None:
            continue
        df, _ = parse_hourly(hit.json(), req.models)
        frames.append(df)
    if not frames:
        return None
    df = pd.concat(frames)
    df = df[~df.index.duplicated(keep="first")].sort_index()
    return df.rename(columns=RENAME)


def cell_elevations(probe_requests) -> dict[tuple[float, float], float]:
    """(lat, lon) of the station -> elevation (m) of the model grid cell, from cached probes."""
    out = {}
    for req in probe_requests:
        hit = read_cached(req.api_url, req.params())
        if hit is not None:
            _, meta = parse_hourly(hit.json(), req.models)
            out[(round(req.lat, 4), round(req.lon, 4))] = float(meta["elevation_used_m"])
    return out


def upper_cell_elevation(plan: StationRequests) -> float | None:
    """Grid-cell elevation of a GSM upper-air plan (its requests use elevation=nan)."""
    for req in plan.requests:
        hit = read_cached(req.api_url, req.params())
        if hit is not None:
            return float(parse_hourly(hit.json(), req.models)[1]["elevation_used_m"])
    return None


def station_features(
    events: pd.DataFrame, hourly: pd.DataFrame, cell_elev: float | None, source_label: str
) -> pd.DataFrame:
    """Feature rows for the events of ONE station; rows without usable coverage are omitted."""
    lat, lon = float(events["lat"].iloc[0]), float(events["lon"].iloc[0])
    elev = float(events["elevation_m"].iloc[0])
    derived = derive_hourly(hourly, lat, lon)
    rows = []
    for ev in events.itertuples():
        feats = aggregate_window(derived, ev.window_end_utc)
        if feats is None:
            continue
        feats.update(
            event_id=ev.event_id,
            elevation_m=elev,
            lat=lat,
            elev_minus_cell_m=elev - cell_elev if cell_elev is not None else float("nan"),
            feature_source=source_label,
        )
        rows.append(feats)
    return pd.DataFrame(rows)


def build(offline: bool = True, write: bool = True) -> pd.DataFrame:
    """Build the full dataset from the cache (the network step is run by build_dataset.main)."""
    (slf, slf_rep), (snotel, snotel_rep) = load_filtered_labels()
    groups, plans = all_requests(slf, snotel)
    for df in (slf, snotel):
        df["event_id"] = (
            df["source"]
            + ":"
            + df["station_id"]
            + ":"
            + df["obs_time_utc"].dt.strftime("%Y%m%dT%H%M")
        )
    slf_probe = cell_elevations(groups["slf_cell_elevation"])
    sno_probe = cell_elevations(groups["snotel_cell_elevation"])
    by_id = {p.station_id: p for p in plans["swiss"]}

    feats, n_in = [], {"slf_envidat": len(slf), "snotel": len(snotel)}
    for sid, g in slf.groupby("station_id"):
        surface = load_series(by_id[sid])
        cell = gsm_cell(float(g["lat"].iloc[0]), float(g["lon"].iloc[0]))
        upper = load_series(by_id[f"gsm_{cell[0]:.1f}_{cell[1]:.1f}"])
        if surface is None:
            continue
        hourly = surface.join(upper, how="left") if upper is not None else surface
        key = (round(float(g["lat"].iloc[0]), 4), round(float(g["lon"].iloc[0]), 4))
        feats.append(station_features(g, hourly, slf_probe.get(key), FEATURE_SOURCE_SLF))
    sn_by_id = {p.station_id: p for p in plans["snotel"]}
    for sid, g in snotel.groupby("station_id"):
        hourly = load_series(sn_by_id[sid])
        if hourly is None:
            continue
        key = (round(float(g["lat"].iloc[0]), 4), round(float(g["lon"].iloc[0]), 4))
        feats.append(station_features(g, hourly, sno_probe.get(key), FEATURE_SOURCE_SNOTEL))

    feat_df = pd.concat([f for f in feats if len(f)], ignore_index=True)
    events = pd.concat([slf, snotel], ignore_index=True).merge(
        feat_df, on="event_id", how="inner", validate="1:1", suffixes=("", "_feat")
    )
    events = events.drop(columns=[c for c in events if c.endswith("_feat")])
    dropped = {src: n_in[src] - int((events["source"] == src).sum()) for src in n_in}
    events = events.sort_values(["source", "station_id", "obs_time_utc"]).reset_index(drop=True)

    if write:
        paths.CACHE_ROOT.mkdir(parents=True, exist_ok=True)
        events.to_parquet(paths.EVENTS_PARQUET, index=False)
        manifest = build_manifest(
            events,
            {"slf_envidat": slf_rep, "snotel": snotel_rep},
            dropped,
            open_meteo_cost(),
            {"slf_envidat": FEATURE_SOURCE_SLF, "snotel": FEATURE_SOURCE_SNOTEL},
        )
        problems = validate_manifest(manifest)
        if problems:
            raise ValueError(f"manifest invalid: {problems}")
        write_manifest(manifest, paths.MANIFEST_PATH)
    return events


def open_meteo_cost() -> dict:
    """Weighted API cost per ledger note (request group) and in total."""
    b = Budget()
    by_note: dict[str, float] = {}
    for e in b._entries:  # noqa: SLF001 (read-only use of the ledger)
        by_note[e["note"] or "unlabelled"] = by_note.get(e["note"] or "unlabelled", 0.0) + e["cost"]
    return {
        "total": round(b.total_spent(), 2),
        "by_request_group": {k: round(v, 2) for k, v in by_note.items()},
    }
