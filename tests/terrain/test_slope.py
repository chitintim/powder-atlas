"""Slope overlay maths, PNG writer and tile assembly (Pillow tests skipped without it)."""

import io
import json
import math
import struct
import zlib

import numpy as np
import pytest

from powder_atlas.terrain import slope as sl
from powder_atlas.terrain import slope_math as sm
from powder_atlas.terrain.slope_png import SIGNATURE, encode_png, png_size

Z, TS = 12, 512


def plane(lat, slope_deg, azimuth_deg, size=40):
    """Elevation grid of an inclined plane near ``lat``; azimuth = direction it rises towards."""
    _, gy = sm.lonlat_to_global_px(0.0, lat, Z, TS)
    y0 = int(gy) - size // 2
    ps = sm.row_pixel_size_m(y0, size, Z, TS)
    north = np.zeros((size, size))
    # metres north of the first row: rows go south, so accumulate upwards
    north[:, :] = np.cumsum(ps[::-1])[::-1][:, None] - ps[-1]
    east = np.cumsum(np.tile(ps[:, None], (1, size)), axis=1)
    az = math.radians(azimuth_deg)
    t = math.tan(math.radians(slope_deg))
    return t * (north * math.cos(az) + east * math.sin(az)), ps


def test_decode_terrarium():
    rgb = np.array([[[128, 0, 0], [129, 10, 128], [0, 0, 0], [255, 255, 255]]], dtype=np.uint8)
    out = sm.decode_terrarium(rgb)
    assert out[0, 0] == 0.0
    assert out[0, 1] == pytest.approx(256 + 10 + 0.5)
    assert out[0, 2] == -32768.0
    assert out[0, 3] == pytest.approx(32767 + 255 / 256)
    with pytest.raises(ValueError):
        sm.decode_terrarium(np.zeros((3, 3)))


@pytest.mark.parametrize("lat", [0.0, 36.7, 43.0, 45.0, 46.0, 60.0])
@pytest.mark.parametrize("slope", [10.0, 30.0, 45.0, 60.0])
@pytest.mark.parametrize("azimuth", [0.0, 90.0, 33.0, 225.0])
def test_horn_slope_on_planes(lat, slope, azimuth):
    elev, ps = plane(lat, slope, azimuth)
    got = sm.horn_slope_deg(elev, ps)[2:-2, 2:-2]
    assert np.all(np.abs(got - slope) < 0.5), (got.min(), got.max())


def test_pixel_size_matters():
    elev, ps = plane(45.0, 45.0, 0.0)
    wrong = sm.horn_slope_deg(elev, float(sm.pixel_size_m(0.0, Z, TS)))[5, 5]
    assert abs(wrong - 45.0) > 5  # ignoring cos(lat) would badly underestimate
    assert sm.pixel_size_m(45.0, Z, TS) == pytest.approx(19.109 * math.cos(math.radians(45)), 1e-3)


def test_horn_flat_and_shape():
    out = sm.horn_slope_deg(np.full((6, 7), 1234.5), 13.0)
    assert out.shape == (6, 7) and np.all(out == 0)
    with pytest.raises(ValueError):
        sm.horn_slope_deg(np.zeros((6, 7)), np.ones(5))


def test_class_boundaries():
    s = np.array([0, 29.999, 30.0, 34.999, 35.0, 39.9, 40.0, 44.99, 45.0, 80, np.nan])
    assert sm.classify(s).tolist() == [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 0]
    sh = sm.class_shares(sm.classify(s))
    assert sum(sh.values()) == pytest.approx(1, abs=1e-3)
    assert list(sh) == list(sm.CLASS_KEYS)


def test_tile_roundtrip_and_mercator():
    for lon, lat in [(140.99, 43.07), (6.98, 45.45), (-111.62, 40.58), (0.0, 0.0)]:
        x, y = sm.lonlat_to_global_px(lon, lat, 12, 512)
        lon2, lat2 = sm.global_px_to_lonlat(x, y, 12, 512)
        assert (float(lon2), float(lat2)) == pytest.approx((lon, lat), abs=1e-9)
        tx, ty = sm.lonlat_to_tile(lon, lat, 12)
        nw_lon, nw_lat = sm.tile_to_lonlat(tx, ty, 12)
        se_lon, se_lat = sm.tile_to_lonlat(tx + 1, ty + 1, 12)
        assert nw_lon <= lon < se_lon and se_lat < lat <= nw_lat
        # the 512 px grid at z12 is the 256 px grid at z13
        xa, ya = sm.lonlat_to_global_px(lon, lat, 13, 256)
        assert (float(xa), float(ya)) == pytest.approx((float(x), float(y)), abs=1e-6)
    assert sm.tile_to_lonlat(0, 0, 0) == pytest.approx((-180.0, 85.0511287798), abs=1e-6)


def test_extent_corners_and_tiles():
    bbox = (140.98, 43.04, 141.03, 43.08)
    padded = sm.pad_bbox(bbox, 500)
    assert padded[0] < bbox[0] and padded[3] > bbox[3]
    ext = sm.pixel_extent(padded, Z, TS, multiple=3)
    assert (ext[2] - ext[0]) % 3 == 0 and (ext[3] - ext[1]) % 3 == 0
    tl, tr, br, bl = sm.extent_corners(ext, Z, TS)
    assert tl[1] == tr[1] > bl[1] == br[1]
    assert tl[0] == bl[0] < tr[0] == br[0]
    assert tl[0] <= padded[0] and tr[0] >= padded[2] and tl[1] >= padded[3] and bl[1] <= padded[1]
    # tiles cover the window plus a 1 px margin
    tiles = sm.tiles_for_extent(ext, TS)
    xs = {t[0] for t in tiles}
    assert min(xs) * TS <= ext[0] - 1 and (max(xs) + 1) * TS >= ext[2] + 1


def test_block_mean():
    a = np.arange(16, dtype=float).reshape(4, 4)
    assert sm.block_mean(a, 2).tolist() == [[2.5, 4.5], [10.5, 12.5]]
    with pytest.raises(ValueError):
        sm.block_mean(a, 3)


def _decode_png(data: bytes):
    assert data[:8] == SIGNATURE
    pos, chunks, idat = 8, {}, b""
    while pos < len(data):
        n = struct.unpack(">I", data[pos : pos + 4])[0]
        kind, body = data[pos + 4 : pos + 8], data[pos + 8 : pos + 8 + n]
        assert struct.unpack(">I", data[pos + 8 + n : pos + 12 + n])[0] == zlib.crc32(kind + body)
        if kind == b"IDAT":
            idat += body
        chunks[kind] = body
        pos += 12 + n
    return chunks, zlib.decompress(idat)


def test_png_writer_structure():
    cls = np.array([[0, 1, 2], [3, 4, 0]], dtype=np.uint8)
    data = encode_png(cls, sl.PALETTE)
    assert png_size(data) == (3, 2)
    chunks, raw = _decode_png(data)
    assert chunks[b"tRNS"][0] == 0  # class 0 fully transparent
    assert all(a > 0 for a in chunks[b"tRNS"][1:])
    assert len(chunks[b"PLTE"]) == 3 * len(sl.PALETTE)
    assert len(raw) == 2 * (1 + 2)  # 3 px at 4 bit = 2 bytes + filter byte, 2 rows
    with pytest.raises(ValueError):
        encode_png(np.array([[9]], dtype=np.uint8), sl.PALETTE)


def test_png_roundtrip_with_pillow():
    Image = pytest.importorskip("PIL.Image")
    rng = np.random.default_rng(1)
    cls = rng.integers(0, 5, size=(37, 53)).astype(np.uint8)
    im = Image.open(io.BytesIO(encode_png(cls, sl.PALETTE)))
    assert im.size == (53, 37)
    rgba = np.asarray(im.convert("RGBA"))
    assert np.all(rgba[cls == 0][:, 3] == 0)
    assert np.all(rgba[cls > 0][:, 3] > 0)
    assert np.array_equal(np.asarray(im), cls)  # palette indices survive


def _png_tile(elev, size):
    from PIL import Image

    v = np.asarray(elev, dtype=np.float64) + 32768.0
    r = np.floor(v / 256)
    g = np.floor(v - r * 256)
    b = np.floor((v - np.floor(v)) * 256)
    arr = np.stack([r, g, b], axis=-1).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    assert arr.shape[0] == size
    return buf.getvalue()


def test_build_with_fake_tiles_and_fallback():
    pytest.importorskip("PIL")
    lat = 45.45
    bbox = (6.95, lat - 0.01, 6.99, lat + 0.01)
    # A 42 degree plane rising to the north, expressed in whichever grid the source uses.
    calls = []
    _, row_c = sm.lonlat_to_global_px(6.97, lat, Z, TS)
    ps_c = float(sm.pixel_size_m(lat, Z, TS))  # same metres per pixel on both grids

    def make_get(ok_source):
        def get(src, x, y):
            calls.append((src.name, x, y))
            if src.name != ok_source:
                return None
            ts = src.tile_size
            scale = 2 ** (Z - src.z) * (TS / ts)  # rows of this grid per z12/512 row
            rows = (y * ts + np.arange(ts)) / scale
            elev_col = 1000.0 + (row_c - rows) * ps_c * math.tan(math.radians(42))
            return _png_tile(np.tile(elev_col[:, None], (1, ts)), ts)

        return get

    res = sl.build_resort_slope("test", bbox, make_get("aws-terrarium z13"))
    assert res.source.name == "aws-terrarium z13"  # mapterhorn returned None, so fallback
    assert any(c[0] == "mapterhorn z12" for c in calls)
    assert np.all(res.classes[3:-3, 3:-3] == 3)  # 42 degree plane -> class 40-45
    entry = sl.index_entry(res, "2026-01-01T00:00:00Z")
    assert entry["share_by_class"]["40-45"] > 0.9
    assert entry["dem_source"] == "aws-terrarium z13"
    with pytest.raises(RuntimeError):
        sl.build_resort_slope("test", bbox, lambda *_: None)


def test_index_entry_schema():
    cls = np.zeros((4, 6), dtype=np.uint8)
    cls[0, 0] = 4
    src = sl.MAPTERHORN
    ext = (2_000_000, 1_000_000, 2_000_006, 1_000_004)
    res = sl.SlopeResult(
        "x", src, ext, 1, np.zeros((4, 6)), cls, encode_png(cls, sl.PALETTE), 1, (0, 0, 0, 0)
    )
    e = sl.index_entry(res, "2026-01-01T00:00:00Z")
    json.dumps(e)
    assert e["png"] == "slope/x.png" and len(e["corners"]) == 4
    assert [c["min_deg"] for c in e["classes"]] == [30, 35, 40, 45]
    assert e["classes"][-1]["max_deg"] is None
    assert set(e["share_by_class"]) == set(sm.CLASS_KEYS)
    assert e["size_px"] == [6, 4]
