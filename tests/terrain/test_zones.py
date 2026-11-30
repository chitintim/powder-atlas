"""Zone raster maths, RGBA writer, builder with fake tiles, index schema."""

import io
import json
import math

import numpy as np
import pytest

from powder_atlas.terrain import slope_math as sm
from powder_atlas.terrain import zones as zn
from powder_atlas.terrain import zones_math as zm
from powder_atlas.terrain.zones_png import encode_rgba

PS = 10.0  # metres per pixel for the analytic planes


def plane(slope_deg, downhill_bearing_deg, size=21):
    """DEM (rows run south) that falls towards the given compass bearing."""
    t = math.tan(math.radians(slope_deg))
    ys, xs = np.mgrid[0:size, 0:size].astype(float)
    east, north = xs * PS, -ys * PS
    b = math.radians(downhill_bearing_deg)
    return 1500.0 - t * (east * math.sin(b) + north * math.cos(b))


@pytest.mark.parametrize(
    ("bearing", "name"),
    [
        (0, "N"),
        (45, "NE"),
        (90, "E"),
        (135, "SE"),
        (180, "S"),
        (225, "SW"),
        (270, "W"),
        (315, "NW"),
    ],
)
def test_plane_aspect(bearing, name):
    slope, brg = zm.slope_aspect(plane(30, bearing), PS)
    inner = (slice(3, -3), slice(3, -3))
    assert np.allclose(slope[inner], 30, atol=0.3)
    assert np.all(zm.aspect_index(brg[inner]) == zm.ASPECTS.index(name))


def test_named_planes_class_codes():
    for bearing, name in ((0, "N"), (90, "E"), (225, "SW")):
        codes = zm.classify_zones(plane(30, bearing), PS, 1000, 1500, 2000, smooth=3)
        inner = codes[4:-4, 4:-4]
        assert np.all(inner == zm.encode(1, zm.ASPECTS.index(name)))
        assert zm.cell_key(int(inner[0, 0])) == f"mid/{name}"


def test_cone_has_all_eight_sectors_in_place():
    n = 81
    ys, xs = np.mgrid[0:n, 0:n].astype(float)
    cx = cy = n // 2
    r = np.hypot(xs - cx, ys - cy) * PS
    dem = 2000.0 - r * math.tan(math.radians(30))  # a peak: slopes face away from the centre
    codes = zm.classify_zones(dem, PS, 1000, 1500, 2000, smooth=3)
    asp = (codes.astype(int) - 1) % 8
    for k, (dy, dx) in enumerate(
        [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
    ):
        y, x = cy + dy * 25, cx + dx * 25  # N is up the image (row decreases)
        assert codes[y, x] > 0
        assert asp[y, x] == k, (k, asp[y, x])
    assert set(asp[codes > 0].tolist()) == set(range(8))


def test_aspect_sector_edges():
    assert zm.aspect_index(np.array([0.0, 22.4, 22.6, 337.4, 337.6, 359.9])).tolist() == [
        0, 0, 1, 7, 0, 0,
    ]  # fmt: skip


def test_band_thresholds_and_limits():
    assert zm.band_thresholds(1000, 1400, 2000) == (1200.0, 1700.0)
    e = np.array([1199.0, 1200.0, 1500.0, 1700.0, 1701.0])
    assert zm.band_index(e, (1200.0, 1700.0)).tolist() == [0, 1, 1, 1, 2]
    # vertical limits: 250 m beyond base_m / top_m (flat input, slope rule off)
    row = np.array([749, 750, 1200, 2250, 2251], dtype=float)
    dem = np.repeat(row[None, :], 5, axis=0)
    cols = zm.classify_zones(dem, 1.0, 1000, 1400, 2000, smooth=1, min_slope_deg=-1.0)[2]
    assert cols[0] == 0 and cols[4] == 0
    assert cols[1] > 0 and cols[3] > 0
    assert [(int(c) - 1) // 8 for c in cols[1:4]] == [0, 1, 2]


def test_min_slope_rule():
    below = zm.classify_zones(plane(7.5, 90), PS, 1400, 1500, 1600, smooth=1)
    above = zm.classify_zones(plane(8.5, 90), PS, 1400, 1500, 1600, smooth=1)
    assert np.all(below[3:-3, 3:-3] == 0)
    assert np.all(above[3:-3, 3:-3] > 0)


def test_encode_decode():
    seen = set()
    for band in range(3):
        for asp in range(8):
            c = zm.encode(band, asp)
            assert 1 <= c <= 24
            assert zm.decode(c) == (band, asp)
            seen.add(c)
    assert seen == set(range(1, 25))
    for bad in (0, 25):
        with pytest.raises(ValueError):
            zm.decode(bad)
    assert zm.cell_key(1) == "base/N" and zm.cell_key(24) == "top/NW"


def test_mode_filter_hand_made():
    a = np.array(
        [
            [5, 5, 5, 5, 5],
            [5, 5, 9, 5, 5],  # isolated 9 is outvoted
            [5, 5, 5, 5, 5],
            [0, 0, 0, 3, 3],
            [0, 0, 0, 3, 3],
        ],
        dtype=np.uint8,
    )
    out = zm.mode_filter(a)
    assert out[1, 2] == 5
    assert np.all(out[:2] == 5)
    assert out[4, 0] == 0 and out[4, 4] == 3
    # tie keeps the centre
    t = np.array([[1, 1, 2, 2]] * 3, dtype=np.uint8)
    assert zm.mode_filter(t)[1].tolist() == [1, 1, 2, 2]


def test_rgba_and_roundtrip():
    rng = np.random.default_rng(3)
    codes = rng.integers(0, 25, size=(37, 53)).astype(np.uint8)
    rgba = zm.to_rgba(codes)
    assert np.all(rgba[codes == 0] == 0)
    data = encode_rgba(rgba)
    Image = pytest.importorskip("PIL.Image")
    im = Image.open(io.BytesIO(data))
    assert im.mode == "RGBA" and im.size == (53, 37)
    back = np.asarray(im)
    assert np.array_equal(back, rgba)
    lit = back[back[..., 3] > 0]
    assert np.all((lit[:, 1] == 0) & (lit[:, 2] == 0) & (lit[:, 3] == 255))
    assert lit[:, 0].min() >= 1 and lit[:, 0].max() <= 24
    with pytest.raises(ValueError):
        encode_rgba(np.zeros((3, 3, 3), dtype=np.uint8))


def test_shares():
    codes = np.array([[0, 1, 1, 24]], dtype=np.uint8)
    by, cls = zm.shares(codes)
    assert cls == 0.75 and by["base/N"] == pytest.approx(0.6667, abs=1e-4)
    assert by["top/NW"] == pytest.approx(0.3333, abs=1e-4)
    assert len(by) == 24


def _png_tile(elev):
    from PIL import Image

    v = np.asarray(elev, dtype=np.float64) + 32768.0
    r = np.floor(v / 256)
    g = np.floor(v - r * 256)
    b = np.floor((v - np.floor(v)) * 256)
    buf = io.BytesIO()
    Image.fromarray(np.stack([r, g, b], axis=-1).astype(np.uint8)).save(buf, format="PNG")
    return buf.getvalue()


def test_build_with_fake_tiles_and_index_entry():
    pytest.importorskip("PIL")
    Z, TS = 12, 512
    lat = 45.45
    bbox = (6.95, lat - 0.01, 6.99, lat + 0.01)
    _, row_c = sm.lonlat_to_global_px(6.97, lat, Z, TS)
    ps_c = float(sm.pixel_size_m(lat, Z, TS))

    def get(src, x, y):
        if src.name != "mapterhorn z12":
            return None
        rows = y * TS + np.arange(TS)
        # 30 degree slope that falls towards the south: higher rows (further south) are lower
        col = 1500.0 - (rows - row_c) * ps_c * math.tan(math.radians(30))
        return _png_tile(np.tile(col[:, None], (1, TS)))

    res = zn.build_resort_zones("fake", bbox, (1000, 1500, 2000), get)
    assert res.factor == 1 and res.codes.max() <= 24
    cls = res.codes[res.codes > 0]
    assert np.all((cls - 1) % 8 == zm.ASPECTS.index("S"))
    e = zn.index_entry(res)
    assert e["width"] == res.codes.shape[1] and e["height"] == res.codes.shape[0]
    assert e["band_thresholds_m"] == {"base_mid": 1250.0, "mid_top": 1750.0}
    assert sum(e["share_by_cell"][f"{b}/S"] for b in zm.BANDS) == pytest.approx(1.0, abs=0.01)
    assert len(e["corners"]) == 4
    json.dumps(e)
