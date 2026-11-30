"""Write the class raster as a small 4-bit palette PNG with a transparency chunk (no Pillow)."""

from __future__ import annotations

import struct
import zlib

import numpy as np

SIGNATURE = b"\x89PNG\r\n\x1a\n"


def _chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def _pack4(classes: np.ndarray) -> np.ndarray:
    h, w = classes.shape
    if w % 2:
        classes = np.pad(classes, ((0, 0), (0, 1)))
    return (classes[:, 0::2] << 4 | classes[:, 1::2]).astype(np.uint8)


def _filtered(rows: np.ndarray, kind: int) -> bytes:
    """Apply PNG filter 0 (none), 1 (sub) or 2 (up) to packed rows (1 byte per pixel group)."""
    if kind == 0:
        f = rows
    elif kind == 1:
        f = rows.copy()
        f[:, 1:] = (rows[:, 1:].astype(np.int16) - rows[:, :-1]).astype(np.uint8)
    else:
        f = rows.copy()
        f[1:] = (rows[1:].astype(np.int16) - rows[:-1]).astype(np.uint8)
    out = np.empty((rows.shape[0], rows.shape[1] + 1), dtype=np.uint8)
    out[:, 0] = kind
    out[:, 1:] = f
    return out.tobytes()


def encode_png(classes: np.ndarray, palette: list[tuple[int, int, int, int]]) -> bytes:
    """Encode a class-index raster (0..len(palette)-1, at most 16 colours) as a palette PNG.

    ``palette`` is RGBA per class; class 0 should have alpha 0. Picks whichever of three PNG
    row filters compresses best, at zlib level 9.
    """
    c = np.asarray(classes, dtype=np.uint8)
    if c.ndim != 2 or c.size == 0:
        raise ValueError("classes must be a non-empty 2-D array")
    if len(palette) > 16 or int(c.max()) >= len(palette):
        raise ValueError("class index outside the palette (4-bit palette, max 16 colours)")
    h, w = c.shape
    packed = _pack4(c)
    idat = min(
        (zlib.compress(_filtered(packed, k), 9) for k in (0, 1, 2)),
        key=len,
    )
    plte = b"".join(bytes(rgba[:3]) for rgba in palette)
    trns = bytes(rgba[3] for rgba in palette)
    ihdr = struct.pack(">IIBBBBB", w, h, 4, 3, 0, 0, 0)
    return (
        SIGNATURE
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"PLTE", plte)
        + _chunk(b"tRNS", trns)
        + _chunk(b"IDAT", idat)
        + _chunk(b"IEND", b"")
    )


def png_size(data: bytes) -> tuple[int, int]:
    """(width, height) from a PNG's IHDR."""
    if data[:8] != SIGNATURE:
        raise ValueError("not a PNG")
    w, h = struct.unpack(">II", data[16:24])
    return w, h
