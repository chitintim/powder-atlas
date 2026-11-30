# powder-atlas

Working name. A free web app that tells skiers where the good powder is now and
over the next few days, per resort, elevation band and aspect, with plain-English
explanations, 3D terrain and avalanche context.

First regions: northern Japan (Hokkaido, Tohoku, Niigata/Nagano) and the French Alps.

## Status

Day-one scaffold. Nothing works yet. See [docs/STATUS.md](docs/STATUS.md) for
where things stand.

## The powder-quality idea

"Good powder" is more than "it snowed". The model will combine:

- New snow amount over the last hours and days.
- Snow density, or snow-to-liquid ratio: cold, light snow skis better than wet snow.
- Storm layering: right-side-up (light on heavy) is good, upside-down (heavy on light) is not.
- Wind: transport, scouring and wind slab.
- What happened after the storm: temperature, sun and crust history, by aspect and elevation.
- What lies underneath: a thin cover over rocks or an old crust changes the day.
- How fast it gets tracked out: lift access, terrain, crowds and time since the snowfall.

The output is a score per resort, elevation band and aspect, plus a short
explanation of why.

## Principles

- Free to use and to run. No API keys, no accounts, no paid services.
- Open data only, used within its published terms. See [DATA_LICENSES.md](DATA_LICENSES.md).
- Explainable, traditional models over black boxes, so the reasons can be shown.
- Honest backtesting. Failures get reported as well as wins.
- Avalanche information is context, never go/no-go advice. Always read the
  official bulletin for your area. Where no official bulletin exists, the app
  says so.

## Layout

- `src/powder_atlas/` Python data pipeline and model.
- `tests/` Python tests.
- `web/` the static front end.
- `docs/` research, design, evaluation, status and roadmap.
- `.github/workflows/` CI.

## Quick start

Python 3.12+ with [uv](https://docs.astral.sh/uv/), and Node.js for the front end.

```bash
uv sync
uv run pytest
npm --prefix web install
npm --prefix web run dev
```

## Licence

Code is MIT, see [LICENSE](LICENSE). Data and map tiles keep their own
licences, see [DATA_LICENSES.md](DATA_LICENSES.md).
