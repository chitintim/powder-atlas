"""The calls made by ``pipeline.py`` and ``probability/run.py``: policy plus failure tolerance.

Archive when the run was online (or ``--archive`` was passed), unless ``--no-archive``. The
default folder is only used for runs that write to the default web data folder, so a test or a
trial run with ``--out elsewhere`` never touches ``data/archive`` unless ``--archive-dir`` or
``--archive`` says so.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from datetime import datetime
from pathlib import Path
from typing import Any

from powder_atlas.archive import layout as L
from powder_atlas.archive.write import tolerant, write_forecast, write_probability
from powder_atlas.snow.params import DEFAULT_PARAMS


def _inside(p: Path, parent: Path) -> bool:
    p, parent = p.resolve(), parent.resolve()
    return p == parent or parent in p.parents


def _root(
    archive_dir: str | None,
    out_is_default: bool,
    force: bool,
    out_dir: str | None = None,
    log: Callable[[str], None] = print,
) -> Path | None:
    if archive_dir:
        root = Path(archive_dir)
        banned = [L.REPO / "web" / "public"]
        if out_dir:
            banned.append(Path(out_dir))
        for b in banned:
            if _inside(root, b):
                log(f"archive: skipped (--archive-dir may not be inside {b})")
                return None
        return root
    return L.DEFAULT_ROOT if (out_is_default or force) else None


def archive_pipeline(
    docs: Iterable[Any],
    *,
    now: datetime,
    offline: bool,
    force: bool,
    disabled: bool,
    archive_dir: str | None,
    out_is_default: bool,
    out_dir: str | None = None,
    log: Callable[[str], None] = print,
) -> None:
    """``docs`` are ``ResortFile`` objects (or dicts) of the resorts written in this run."""
    root = _root(archive_dir, out_is_default, force, out_dir, log)
    if disabled or root is None:
        return

    def go():
        dicts = [
            d
            if isinstance(d, dict)
            else d.model_dump(mode="json", by_alias=True, exclude={"hourly"})
            for d in docs
        ]
        return write_forecast(
            dicts, root=root, now=now, params=DEFAULT_PARAMS, offline=offline, force=force
        )

    tolerant(go, log)


def archive_probability(
    written_files: Callable[[], list[dict[str, Any]]],
    tz_by_id: Callable[[], dict[str, str]],
    *,
    offline: bool,
    force: bool,
    disabled: bool,
    archive_dir: str | None,
    out_is_default: bool,
    cost: float | None,
    out_dir: str | None = None,
    log: Callable[[str], None] = print,
) -> None:
    """``written_files`` loads the probability files of this run (as dicts) only when needed."""
    root = _root(archive_dir, out_is_default, force, out_dir, log)
    if disabled or root is None:
        return

    def go():
        from datetime import UTC

        docs = written_files()
        if not docs:
            from powder_atlas.archive.write import ArchiveSkipped

            raise ArchiveSkipped("no ensemble files written")
        now = max(L.parse_utc(d["generated_at"]) for d in docs).astimezone(UTC)
        return write_probability(
            docs,
            tz_by_id(),
            root=root,
            now=now,
            params=DEFAULT_PARAMS,
            offline=offline,
            force=force,
            weighted_api_cost=cost,
        )

    tolerant(go, log)
