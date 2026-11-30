"""8-bit RGBA PNG writer (no Pillow) for the zone raster, max zlib compression."""

from __future__ import annotations

import struct
import zlib

import numpy as np

from .slope_png import SIGNATURE, _chunk


def _filtered(rows: np.ndarray, kind: int, bpp: int = 4) -> bytes:
    """rows: H x (W*4) uint8; PNG filter 0 none, 1 sub, 2 up."""
    if kind == 0:
        f = rows
    elif kind == 1:
        f = rows.copy()
        f[:, bpp:] = (rows[:, bpp:].astype(np.int16) - rows[:, :-bpp]).astype(np.uint8)
    else:
        f = rows.copy()
        f[1:] = (rows[1:].astype(np.int16) - rows[:-1]).astype(np.uint8)
    out = np.empty((rows.shape[0], rows.shape[1] + 1), dtype=np.uint8)
    out[:, 0] = kind
    out[:, 1:] = f
    return out.tobytes()


def encode_rgba(rgba: np.ndarray) -> bytes:
    a = np.ascontiguousarray(rgba, dtype=np.uint8)
    if a.ndim != 3 or a.shape[2] != 4 or a.size == 0:
        raise ValueError("expected a non-empty H x W x 4 uint8 array")
    h, w, _ = a.shape
    rows = a.reshape(h, w * 4)
    idat = min((zlib.compress(_filtered(rows, k), 9) for k in (0, 1, 2)), key=len)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return SIGNATURE + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")
