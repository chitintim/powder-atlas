# Contributing

Two people work on this: GitHub `chitintim` and `rainewongg`. These rules keep
two people from getting in each other's way. They are short on purpose.

## Set-up

You need [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 for you) and Node.js (current LTS; CI uses 24).

```bash
uv sync --all-groups     # Python: runtime + every dependency group below
npm --prefix web ci      # front end, exact versions from package-lock.json
```

Optional Python dependency groups:

| Group | Contains | You need it for |
|---|---|---|
| `dev` | pytest, ruff | everything (installed by default) |
| `ml` | pandas, pyarrow, pyproj, scikit-learn, matplotlib | `powder_atlas.ml`, `powder_atlas.evaluation`, the tests under `tests/ml/` and `tests/evaluation/` |
| `terrain` | Pillow | rebuilding slope PNGs (`powder_atlas.terrain.slope`) and its tests |

`uv sync --all-groups` installs all of them, and CI does the same. Run one command with a
group by `uv run --group ml python -m ...`. Without the groups some tests are skipped, and CI
fails on a skip that is not on its allow-list.

## The checks CI runs, and how to run them

CI (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`.
Run the same things before you push.

Python:

```bash
uv sync --locked --all-groups
uv run ruff check .
uv run ruff format --check .          # fix with: uv run ruff format .
uv run pytest -q -rs --junitxml=pytest-report.xml
uv run python .github/scripts/check_skips.py pytest-report.xml
```

The last command fails if any test was skipped that is not on the allow-list
in that file. A silently skipped test must never keep CI green. Add an entry
there only with a reason.

**Tests.** pytest imports test modules by their base name, so two files called
`test_x.py` in different folders clash. Give every test file a unique name
(`tests/test_layout.py` fails the run if two share a name). Run the **full** suite,
`uv run --all-groups pytest -q`, before you push, not only the folder you changed:
a change in one package often breaks a test in another (the exporter, the pipeline and
the contract are tested from several places).

Web:

```bash
npm --prefix web run lint
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
npm --prefix web run check-dist       # fails if sample data leaked into the build
npm --prefix web run css-audit        # fails if the built styles use anything but the design tokens
```

Not run by CI, but run these after you generate data:

- `npm --prefix web run validate-data` checks the real files in `web/public/data/` against the validators the site uses.
- `npm --prefix web run check-consistency` checks that the files agree: the same figure for the same resort and day in
  the index, the resort files, the run files and `summary.json`, and every stretch against its own days.

**The 3D map is tested without looking at it.** Colour steps are held to computed contrast numbers in both themes
(`web/src/lib/mapFeatures.test.ts`); every "Show me round" view is checked against the committed zone images of all
resorts (`web/src/lib/mapTourResorts.test.ts`); where the safety notices sit is checked in
`web/src/views/mapNotices.test.ts`. If you rebuild zone rasters or change the ramp, run these. On the development
server only, the open map is on `window.__paMap` for reading layers and camera from the console. None of this shows
that it looks good; a person still has to look.

`web/src/testing/fixtures/summary-2026-12-23.json` is a frozen copy of real output, used by tests. Do not regenerate
it to make a test pass; tests read their expected values from it. The development sample data comes from
`npm --prefix web run sample-data` and is invented.

The `Site` workflow (`.github/workflows/site.yml`) runs on a timer four times a day and publishes to GitHub Pages. It
can also be run by hand, and then publishes only if "publish" is ticked. It has no push or pull request trigger. One
attempt at fetching data is the reusable workflow `site-data.yml`; the logic around it is in `scripts/`
(`check_data.py`, `fetch_published.py`, `run_status.py`), tested in `tests/ci/`. The scripts run on the runner's own
`python3`, so keep them to the standard library. The header comments of `site.yml` say when a run ends red.

## Branches and pull requests

- `main` stays green. Never force-push `main` and never rewrite its history.
- Work on a short-lived branch (`feature/density-model`, `fix/wind-sector`). Open a pull request within a few days.
- Keep pull requests small: one idea, a few hundred lines at most. Say what changed, why, and what you ran.
- The other person reviews. Do not merge your own pull request without a look from the other, except for typos in docs.
- Do not commit generated output (see below), large files or secrets.

## Commit messages

Imperative subject, 50 to 72 characters: "Add wind sector to resort file". Leave a blank line,
then the **why** in the body: what problem, what you tried, what you decided. The diff already shows the what.

## Where things go

| Thing | Where |
|---|---|
| Python code | `src/powder_atlas/<package>/` |
| Python tests | `tests/<package>/`, same name as the package |
| Workflow scripts and their tests | `scripts/`, `tests/ci/` |
| Web code and its tests | `web/src/`, tests next to the file (`*.test.ts`) |
| Design decisions | `docs/design/` |
| Sourced research notes | `docs/research/` |
| Evaluations and checks | `docs/evaluation/NN_topic.md` (failures included) |
| Downloaded data | `data/cache/` (git-ignored, **never committed**) |
| Built site data | `web/public/data/` (forecasts, `avalanche/`, `probability/`, `summary.json`; git-ignored, **never committed**) |
| Terrain files | `web/public/terrain/` (**committed** output, so CI and the site need no tile downloads) |
| Logistics files | `web/public/logistics/transfers.json` (**committed**; built once from `registry/gateways.json`), `origins.json` and `routes.json` (**committed**; built from `registry/origins.json` and `registry/routes.json`) |
| Resort facts and links | `web/public/meta/resorts.json` (**committed**; `uv run python -m powder_atlas.meta`, from `registry/links.json` and the terrain files; do not edit by hand) |

Keep the repo lean. Check file sizes before committing anything under `web/public/`.

## Rules of the house

- **No API keys, sign-ups or paid services.** Use key-less open data within its published terms.
- **Be polite to servers.** Cache every response, pace requests, and send exactly this User-Agent: `powder-atlas/0.1 (open-source research)`. No personal details in requests.
- **Open-Meteo budget.** One full pipeline run is about 380 weighted calls of 10,000 per day (10 days back, 8 ahead), and the ensemble stage is about 370 more. The client keeps a daily and an hourly budget across processes and refuses to pass it. Use `--offline` while you work.
- **No sample data in production.** Sample data exists for the development server only. `npm run check-dist` must pass.
- **Every modelling claim has a source, or is marked HEURISTIC** in `src/powder_atlas/snow/params.py`. Docs that state a model fact cite it. Backtests report failures as well as wins.
- **Avalanche content, three rules.**
  1. Show official bulletins as published. Never change, average, upgrade, downgrade or summarise a danger level.
  2. Never write go or no-go language, and never say "safe" or "stable". Our own numbers never use the official colours, the numerals 1 to 5 or the danger words.
  3. An expired bulletin is never shown as current. Where we have no bulletin source, say so: "We have no avalanche bulletin source for this area. That is not a sign of safety."
  The wording is in [docs/design/06_safety_and_risk.md](docs/design/06_safety_and_risk.md).
- **Changing the JSON contract** (the files the pipeline writes and the site reads) means editing
  [docs/design/00_contract_v0.md](docs/design/00_contract_v0.md) in the same pull request as the Python and
  the TypeScript code on both sides. `summary.json` is specified in
  [docs/design/12_summary_file.md](docs/design/12_summary_file.md).
- **Licences.** If you add a data source, add it to `DATA_LICENSES.md` with its credit string in the same pull request.

## Add a resort

1. Add an entry to `registry/seed.json` (OpenSkiMap area id prefix or a name pattern with a box; see `registry/README.md`).
2. Build the registry: `uv run python -m powder_atlas.registry.build` (cached, polite, a few minutes).
3. Terrain: `uv run python -m powder_atlas.terrain.build --fetch`, then
   `uv run --group terrain python -m powder_atlas.terrain.slope --resort <id>`.
4. French resorts: `uv run python -m powder_atlas.avalanche.run --rebuild-regions` assigns the bulletin massif.
5. Check the region has a model plan (`src/powder_atlas/fetch/plan.py`), then run the pipeline for it:
   `uv run python -m powder_atlas.pipeline --resort <id>`, and the ensemble stage:
   `uv run python -m powder_atlas.probability.run --resort <id>`.
6. Trip planner: check `registry/gateways.json` lists the right gateway airports for the region, then
   `uv run python -m powder_atlas.logistics.build` (routes the new rows once; it is capped and polite)
   and commit `web/public/logistics/transfers.json`. If you added a gateway, also run
   `uv run python -m powder_atlas.logistics.origins` and commit `origins.json` and `routes.json`.
   Add the resort's own links to `registry/links.json`, then run `uv run python -m powder_atlas.meta`.
7. Update the resort counts in the tests that fail (`tests/registry/`, `tests/terrain/`), run all checks, and
   commit `registry/`, `web/public/terrain/`, `web/public/logistics/` and `web/public/meta/`.

## Change a model parameter

1. Edit the value in `src/powder_atlas/snow/params.py` and keep its label (source or HEURISTIC).
2. Edit the row in section 10 of [docs/design/02_powder_quality_model.md](docs/design/02_powder_quality_model.md) and any anchor
   table in section 6 that quotes it.
3. The worked examples in the spec come from `tests/snow/test_examples.py` (print the new numbers with
   `uv run python tests/snow/_examples.py`). Update the spec numbers and the test expectations together.
4. Run the whole suite. If the change is a tuning based on data, write the evidence as a note in `docs/evaluation/`.

## Report a wrong score

Open an issue, or add a row to the ski-day diary (see section 5a of
[docs/design/05_evaluation_plan.md](docs/design/05_evaluation_plan.md); the planned file is
`docs/evaluation/diary/ski_days.csv`). Fill it in **before** you look at the app, so it stays blind.
Record:

- date, resort, band and aspect(s) you skied, and the hour;
- overall powder quality 0 to 10, loose snow depth in cm (boot depth), density feel 1 (cold smoke) to 5 (heavy);
- surface: dry loose, wind-packed, sun crust, melt-freeze, rain crust, wet, firm or not sure;
- underneath (floated, touched bottom, hit crust, not sure) and wind effect (none, some, lots);
- for two runs you compared, which was better, with band and aspect of each.

Then note the score and `why` the app gave for that cell and day. A screenshot is not needed; the
resort file under `web/public/data/resorts/` for that day is better.
