# Powder quality model v0

Status: draft for implementation, 2026-11-30. Output contract: `00_contract_v0.md`. Evaluation:
`05_evaluation_plan.md` (cited as "05§n"). Research: notes 01, 03, 04, 08.

Labels. **VERIFIED** and **CORRECTED** mean the constant is marked so in the verification addenda of research 03 and
04. **HEURISTIC** means our own choice, to be tuned. Every HEURISTIC number lives in one module,
`src/powder_atlas/physics/heuristics.py`, with the comment "heuristic, to tune" (decision D6). Literature constants
stay in `physics/constants.py` (already there; its existing HEURISTIC entries such as the SLR clip, density clip and
lapse clamp move to `heuristics.py`). The parameter table in section 10 lists both.

## 1. Purpose, scope, non-goals

Purpose: for each resort, day, band (`base`, `mid`, `top`) and aspect (8 sectors), say how good the snow surface is
for powder skiing, as a score 0 to 100 with six visible components, a class, flags and a short "why".

How it works in one paragraph. Each hour the pipeline builds weather at the band height. It adds each hour's snowfall
as a thin layer (a "cohort") with its own density, then lets weather act on the layers: rain wets them, wind moves and
packs them, sun melts the surface, frost refreezes it into crusts, time settles them. At 09:00 local we read off what
a skier would meet: loose-snow depth and density, what lies under it, and how the surface feels.

Non-goals (v0 says so in the UI):

- No track-out (skier traffic), no lift or run status, no base depth. A cell
  with no snowfall in the last 7 days has no cohorts and scores near 0: that
  means "no fresh snow we know of", not "bare ground".
- No avalanche assessment. Wind loading and crusts are surface-quality context.
- No surface hoar, no near-surface facets, no rime, no terrain shading, no forest
  or shelter (research 04 §2.9 gives only HEURISTIC triggers; left out).
- Precipitation is one model grid cell for all bands and aspects. Consequences:
  (i) bands differ in snow amount only through the rain/snow split, never through
  orographic gain; the top band is probably under-forecast and the base band
  over-forecast in wet events; (ii) lee and windward slopes get the same
  snowfall; wind moves it afterwards; (iii) timing and amount errors of the
  model pass straight into the score. A hook `precip_scale_band` (all 1.0) is
  kept for later fitting (05§3).

## 2. Inputs

`ResortForecast` (src/powder_atlas/fetch/models.py), hourly, index `i`. Stamps are the END of each hour.
`precip_mm[i]` is liquid-equivalent water that fell in (t-1 h, t]; radiation is the mean over the same interval.

| Group | Fields used | Notes |
|---|---|---|
| Surface | `temp_2m_c`, `rh_2m_pct`, `precip_mm`, `wind_10m_ms`, `wind_dir_10m_deg`, `surface_pressure_hpa`, `surface_elevation_m` | required |
| Radiation | `ghi_wm2`, `dni_wm2`, `dhi_wm2` | required for the sun terms; if all three are NaN in an hour, use 0 and flag the hour |
| Cloud | `cloud_pct` | night refreeze rule only; NaN means 50 |
| Display only | `gust_10m_ms`, `freezing_level_m`, `dewpoint_2m_c` | not used by the score; model `snow_depth_m` is never used (research 01 §3.5, §9: models diverge) |
| Profile | `levels_hpa` = 925, 850, 800, 700, 600, 500; `temp_c`, `rh_pct`, `wind_ms`, `wind_dir_deg`, `geopot_m` shape (T, L) | 800 hPa is often NaN for IFS; NaN levels are skipped |
| Confidence | `precip_by_model_mm`, `temp_by_model_c`, `model_by_hour` | section 8.3 |
| Registry | `lat`, `lon`, `timezone`, `elevation.{base_m, mid_m, top_m}` | band heights |

Aspects: azimuth of the downslope direction, N 0, NE 45, ... NW 315 degrees. Reference slope b = 30 degrees for all
cells (`slope_deg`).

Time: `t0 = time_utc[0]` (about now minus 7 days, `past_days=7`) is the start of the simulation. The snapshot of a
local date is the hour whose end stamp is 09:00 local; that hour is included. The pipeline re-runs the whole window at
every refresh; no state is stored between runs.

Gaps: a missing required field in hour `i` is linearly filled if the gap is 3 hours or shorter. Longer gaps: the hour
does nothing except settling (g) and albedo ageing (h) with the last known temperature, and the day's confidence is
set to `low`.

## 3. Band meteorology (per band, hourly)

Aspect plays no role here, except for wind direction in 5.3(d) and the sun in 5.3(e). Implemented by
`physics/vertical.py`, `thermo.py`, `density.py`.

3.1 Column. Nodes are the surface point (height `z_g = surface_elevation_m[i]`, the model cell height) and each
pressure level with `geopot_m >= z_g + 50` m. Levels below that are model extrapolations and are dropped
(`level_margin_m` = 50, HEURISTIC). Band height `z_b` is the registry value.

3.2 Temperature `T_b` (deg C): linear in height between nodes (2 m temperature is the surface node). Outside the nodes
(band below the model surface, or above the top level) extrapolate from the two nearest nodes with the slope dT/dz
clamped to [-9.8, +3.0] K/km. HEURISTIC clamp (dry adiabat to a modest inversion). Interior interpolation is never
clamped, so real inversions between nodes are kept.

3.3 Relative humidity `RH_b`: linear in height between nodes, clipped to [1, 100] %. HEURISTIC (linear in RH is a
simplification).

3.4 Pressure `p_b` (hPa): ln(p) linear in height through the surface node (`z_g`, `surface_pressure_hpa`) and the
level nodes (their `levels_hpa`); extrapolated the same way outside.

3.5 Wind. Column speed `u_col(z_b)`: linear in height through the 10 m node (`z_g + 10`) and level nodes; end values
held, never extrapolated. Band speed:

```
u_b = (1 - w_b) * u10 + w_b * u_col(z_b)      w_base = 0.0, w_mid = 0.5, w_top = 1.0   (HEURISTIC)
```

Direction: blend the east/north components with the same weights, then convert back. The base band feels the 10 m wind
(valley, sheltered), the top band the free-air wind at its height (ridge, exposed). One direction for the whole
resort. Gusts are not used.

3.6 Wet-bulb `Tw_b`: solve the psychrometric equation (45 bisection steps)

```
e = RH_b/100 * es(T_b);   es(T) = 6.1094 exp(17.625 T / (T + 243.04))  hPa  (Magnus, Alduchov & Eskridge 1996, recalled)
es(Tw) - 6.6e-4 (1 + 1.15e-3 Tw) p_b (T_b - Tw) = e
```

Constants as in `physics/constants.py` (recalled, standard textbook values; test against Stull 2011 at 1013 hPa within
0.5 deg C: Stull is a sea-level cross-check only, decision D6). `Tw_b` lies between dew point and `T_b`.

3.7 Snow fraction and water amounts (Wang et al. 2019 sigmoid, VERIFIED, Tw in deg C; 50 % at Tw = 0.81 C):

```
fs = 1 / (1 + 6.99e-5 * exp(2 (Tw_b + 3.97)))
S_h = P_h * fs * kappa_b        snowfall, mm w.e.     (kappa_b = precip_scale_band, 1.0)
R_h = P_h * (1 - fs) * kappa_b  rain, mm
```

Second opinion: Jennings et al. 2018 bivariate logistic (VERIFIED): `p = 1/(1 + exp(-10.04 + 1.41 T_b + 0.09 RH_b))`.
It is not used for amounts. It feeds the confidence rule (8.3): hours with precipitation where `|fs - p| > 0.5` count
as phase disagreement.

3.8 Rain-snow line near this band (flag `rain_snow_line_near`). True for a cell if in any hour of the window (snapshot
- 24 h, snapshot + 7 h] with `P_h >= 0.1` mm the band has `0.1 < fs < 0.9`, which is `-0.29 < Tw_b < 1.92` C. The
window ends at 16:00 local (lift hours); hours beyond the data count as absent.

3.9 Kuchera Tmax (needed by 4): maximum of `T_b` and the temperatures of all level nodes with pressure >= 500 hPa and
height >= `z_b` (the column starts at the band, not at the valley); `physics.vertical.max_temp_below_500hpa_k`. If no
level node is above the band, only `T_b` is used.

3.10 Freezing level (resort-level hourly, display): model value if finite; else derived from the column: the lowest
height at which the interpolated temperature crosses 0 C going up from the surface node; if `T2 <= 0`, extrapolate
down with the clamped lapse rate.

3.11 Worked example (checks 3.1 to 3.7; real code values). Cell height `z_g` = 629 m, `T2` = 0.8 C, RH 95 %, `p_sfc` =
940 hPa, `u10` = 6 m/s. Levels (Z m, T C, RH %, wind m/s): 925 hPa (780, -1.2, 90, 9); 850 (1470, -4.5, 85, 12); 700
(3080, -12, 70, 16); 600 (4240, -21, 60, 20); 500 (5560, -32, 50, 25).

| Band | z_b | T_b | RH_b | p_b | u_b | Tw_b | fs | Kuchera Tmax |
|---|---|---|---|---|---|---|---|---|
| base | 570 | 1.38 (extrapolated: local lapse -13 K/km clamped to -9.8) | 97.0 | 945.9 | 6.00 | 1.19 | 0.319 | 1.38 |
| mid | 875 | -1.65 | 89.3 | 914.3 | 7.71 | -2.24 | 0.998 | -1.65 |
| top | 1180 | -3.11 | 87.1 | 880.8 | 10.74 | -3.79 | 1.000 | -3.11 |

(The 800 hPa level is not in this column; it is skipped like any NaN level.) Jennings p at base is 0.348, Stull Tw
1.0: consistent. Density members (section 4) at base: Kuchera 190.0, Hedstrom-Pomeroy 155.2, Crocus 181.0 (`u` 6 m/s,
below the 8 m/s cap), median 181.0.

## 4. New-snow density per hour (per band; same for all aspects)

Members, each clipped to [30, 250] kg/m3 (HEURISTIC clip, D6):

| Member | Formula | Inputs at the band | Status |
|---|---|---|---|
| A Kuchera | `SLR = 12 + 2 (271.16 - Tmax)` if `Tmax > 271.16 K`, else `12 + (271.16 - Tmax)`; clip SLR to [4, 30]; `rho = 1000/SLR` | `Tmax` from 3.9 in K | VERIFIED, CORRECTED branches (Rosenow 2023; Veals 2025); SLR clip HEURISTIC |
| B Hedstrom-Pomeroy | `rho = 67.92 + 51.25 exp(T/2.59)` | `T_b` in C | VERIFIED (print conflict 51.52 vs 51.25, 51.25 used) |
| C Crocus / Pahaut | `rho = max(50, 109 + 6 T + 26 sqrt(U))` | `T_b` in C, `U = min(u_b, 8 m/s)` | VERIFIED; the cap `u_dens_cap` is HEURISTIC (the paper gives no wind height) |

`rho_new = median(A, B, C)`; `rho_lo`, `rho_hi` = min and max. A missing member (no profile: A; no wind: C) is dropped
and the median is taken over the rest. Implementation note: `physics.density.rule_ensemble_density(T_b, min(u_b,
u_dens_cap), Tmax)` already does this; the wind cap is applied by the caller. Output per hour: `rho_new`, `rho_lo`,
`rho_hi` (the spread is the uncertainty shown in the UI as a range, never as a probability).

Hook for ML (decision D9): `DensityModel.predict(features) -> (p50, p10, p90)` with `features` = {`T_b`, `Tw_b`,
`Tmax`, `u_b`, `u10`, `RH_b`, `p_b`, `z_b`, `precip rate`, `month`, `region`}. Config `density_model = "rules"`
(default) or a model file. When a model is active, `rho_new = p50`, `rho_lo/hi = p10/p90`; nothing downstream changes.
Shipping rule: 05§1.

Not modelled: riming, graupel, dendritic-zone depth, sea-effect density (research 03 §1.3; research 08 A7). Japan wet
snow is the likeliest place for a bias.

## 5. Cell state and hourly update

### 5.1 State per cell (resort x band x aspect), 24 cells

| Field | Meaning |
|---|---|
| `cohorts` | list, oldest first, each: `m` mm w.e. (kg/m2), `rho` kg/m3 now, `rho0` kg/m3 as fallen, `t` hour of formation, `storm` id (-1 for wind deposits), `pack` 0..1 (wind-packed degree), `wet` bool, `crust` in {none, sun, melt_freeze, rain} |
| `old` | old surface under all cohorts: `unknown`, `firm`, `sun_crust`, `melt_freeze_crust`, `rain_crust` |
| `old_wet` | the water front has reached the old surface |
| `alb` | surface albedo |
| `L` | liquid water in the surface layer, mm (cap `L_max`) |
| `cause_sun`, `cause_air`, `cause_rain` | mm of liquid from each cause in the current wet episode |
| `refreeze_h` | consecutive freezing hours while wet |
| since last snowfall hour: `pdh` (K h above 0 C), `sw_mj` (absorbed shortwave MJ/m2), `melt_mm`, `rain_mm`, `last_snow_h` | diagnostics for "why" and evaluation; only `last_snow_h` drives a rule (hours since snow) |
| hourly series (kept for 24 h windows) | absorbed shortwave counted only when `T_b >= -8 C` (`sw_eff`), melt, rain, eroded, deposited, transport hours |

`wind_affected_fraction` is derived (5.5), not stored. Storm id: a new id starts when snowfall resumes after more than
`storm_gap_h` = 6 h without a snow hour.

### 5.2 Initialisation at t0

No cohorts, `old = unknown`, `old_wet = False`, `alb = 0.70` (HEURISTIC, between aged and fresh snow), `L = 0`,
counters 0, `last_snow_h = -infinity`.

Consequences. Everything we know is what fell in the window. `underneath` uses the `unknown` value (section 6, item
6). If the powder reaches the bottom of the cohort list and the old surface is still `unknown` and the depth is below
`D_unknown` = 25 cm, flag `thin_cover_unknown` is raised. If the surface wets and refreezes before any snow, `old`
becomes a crust type, so "unknown" can become known.

### 5.3 Order of steps, each hour `h`, for each band, then each aspect `a`

(a) Band meteorology (section 3), density (section 4), sun position at the interval middle `t - 30 min` (NOAA series,
`physics/solar.py`).

(b) Accumulation. If `S_h >= eps_snow` (0.1 mm): append cohort `m = S_h`, `rho = rho0 = rho_new`, `t = h`, `pack = 0`,
`crust = none`, `wet = (Tw_b >= Tw_wet)` with `Tw_wet = 0 C` (HEURISTIC: snow falling at or above 0 C wet-bulb is
wet). Set `last_snow_h = h`; zero `pdh, sw_mj, melt_mm, rain_mm`. A wet new cohort sets `L = max(L, L_wetfall)` (1.0
mm), `cause_air += 1.0`, then `wet_top` below.

`wet_top`: mark cohorts `wet = True` from the top downwards until their mass reaches `m_wet = m_act0 + k_wet * L`
(`m_act0` 2 mm, `k_wet` 2 mm per mm of water; HEURISTIC). If the stack is used up first, set `old_wet = True`.

(c) Rain on snow. If `R_h >= rain_min` (0.2 mm): `L = min(L_max, L + R_h)`, `cause_rain += R_h`, `rain_mm += R_h`,
`refreeze_h = 0`, then `wet_top`.

(d) Wind. Let `u_t = 9.43 + 0.18 T_b + 0.0033 T_b^2` (m/s, Li & Pomeroy 1997 via Gadde & van de Berg 2024, VERIFIED
secondary; dry snow; observed range 4 to 11). Transport is active when `u_b > u_t` AND there is erodible snow. A
cohort is erodible if `wet = False`, `crust = none`, `rho < rho_pmax` (200) and age `<= erodible_age_h` (72 h;
HEURISTIC: older snow is sintered). Strength `s = clip((u_b - u_t)/u_range, 0, 1)`, `u_range = 5` m/s (HEURISTIC). Lee
factor per aspect `lam_a = cos(a - (dir_b + 180))` (+1 lee, -1 windward). Steps, all 8 aspects together:

```
1. Erosion:  E_a = f_erode * s * max(0, -lam_a) * M_a ;  M_a = erodible mass of aspect a (mm)
   taken from the topmost erodible cohorts first.       f_erode = 0.08 per hour (HEURISTIC)
2. Packing (all aspects, erodible cohorts left behind):
   dp = kappa_pack * s * (1 - pack);  pack += dp;  rho += dp * (rho_wp - rho)
   kappa_pack = 0.15 per hour, rho_wp = 280 kg/m3 (both HEURISTIC; wind-slab range 250-400 is recalled)
3. Deposition: D_a = eta * (sum_b E_b) * max(0, lam_a) / sum_b max(0, lam_b)
   new cohort on top: m = D_a, rho = rho0 = rho_wp, pack = 1, storm = -1.   eta = 0.85 (HEURISTIC)
```

Conservation: `sum_a (D_a - E_a) = -(1 - eta) * sum_a E_a <= 0`; the loss is sublimation and export out of the band.
Mass is never created. Windward cells lose snow, lee cells gain a dense layer, cross-wind cells only pack. Nothing
here needs a DEM; Winstral-type indices are future work.

(e) Surface energy and melt.

```
cos_i  = cos b cos z + sin b sin z cos(phi_s - gamma_a), clipped to >= 0
E_slope = DNI * cos_i (zero if z >= 90) + DHI (1 + cos b)/2 + alb * GHI (1 - cos b)/2
E_abs  = (1 - alb) * E_slope                        W/m2, alb from the previous hour
h_ex   = h0 + h1 * min(u_b, u_cap)                  W/m2/K   h0 = 6, h1 = 2.5, u_cap = 10 (HEURISTIC)
Q      = E_abs + h_ex * Tw_b - q_melt_min           W/m2     q_melt_min = 0 (HEURISTIC)
M      = max(Q, 0) * 3600 / 3.34e5                  mm w.e. per hour  (1 MJ/m2 = 2.99 mm, VERIFIED)
```

Slope geometry (pvlib forms, VERIFIED): isotropic sky, ground-reflected term, no terrain shading, no longwave. Reading
of `Q`: the energy surplus of a surface held at 0 C, where `h_ex * Tw_b` lumps sensible, latent and net longwave
exchange. We use `Tw_b` rather than `T_b` because Raleigh et al. (2013, WRR 49:8053, abstract only read) found dew
point the best simple proxy for snow-surface temperature and air temperature the worst; `Tw_b` lies between the two
and is what a wetted, evaporating surface sees. HEURISTIC trigger: the surface melts when `Q > 0`. The only sourced
numbers for sun crust are laboratory ones (Ozeki and Akitaya 1998): shortwave absorption above 200 W/m2 against
surface cooling of 50 to 100 W/m2, a net surplus of 100 to 150 W/m2. Our zero threshold is more eager than that;
expect too many sun crusts until `q_melt_min` is tuned (05§4).

If `M >= melt_wet_min` (0.1 mm): `L = min(L_max, L + M)`; `share_sun = E_abs / (E_abs + h_ex * max(Tw_b, 0))`;
`cause_sun += M * share_sun`, `cause_air += M * (1 - share_sun)`; `melt_mm += M`; `refreeze_h = 0`; `wet_top`. Always:
`pdh += max(T_b, 0)`; `sw_mj += E_abs * 0.0036`.

(f) Refreeze. If `L > 0`, no melt this hour (`M < melt_wet_min`) and no rain, and the freeze test holds (`T_b < 0 C`,
OR night, `cloud <= 0.4` and `T_b < 1.5 C`: a clear-night radiative cooling proxy, HEURISTIC), then `refreeze_h += 1`;
otherwise `refreeze_h = 0`. When `refreeze_h >= N_rf` (3 h):

- if `cause_sun + cause_air + cause_rain < crust_min` (0.3 mm): just dry out
  (`wet = False`, no crust);
- else crust type: `rain` if `cause_rain >= R_rain_crust` (2 mm); else
  `melt_freeze` if `cause_air >= cause_sun`; else `sun`;
- set that type on every `wet` cohort, `rho = max(rho, rho_crust)` (400, HEURISTIC),
  and if `old_wet` or no cohorts exist set `old` to `<type>_crust`;
- clear `wet`, `old_wet`, `L`, causes, `refreeze_h`.

(g) Settling of every cohort (Essery 2015 Eq. 19, VERIFIED, FSM2 DENSTY 1): `rho_max = 500` if `T_b >= 0` or the
cohort is wet, else 300; if `rho < rho_max`: `rho += (rho_max - rho) * (1 - exp(-1/200))`. Mass is kept, so depth is
`m/rho`. No overburden term, as in FSM 1.0. Density never decreases.

(h) Albedo (Essery 2015 Eq. 10, VERIFIED; `physics/albedo.py`): `alb_min` 0.5, `alb_max` 0.85 (the paper prints 0.8,
the FSM2 code 0.85: we use the code value), `tau` 1000 h if no melt this hour, 100 h if `Q > 0`, `S_alpha` 10 kg/m2,
snowfall `S_h` of this hour.

### 5.4 Pseudo-code

```python
for h in range(T):                                   # hours from t0
    for band in bands:
        met = band_meteorology(forecast, h, band)    # section 3 (T,RH,p,u,dir,Tw,fs,Tmax)
        S, R = P[h]*met.fs*k, P[h]*(1-met.fs)*k
        rho_new, lo, hi = density(met)               # section 4
        for a in aspects:                            # (b), (c)
            c = cell[band, a]
            if S >= EPS_SNOW: c.add_cohort(S, rho_new, h, wet=met.Tw >= TW_WET); c.reset_counters()
            if R >= RAIN_MIN: c.rain(R)
        wind_step(cells_of_band, met, h)             # (d) joint over the 8 aspects
        for a in aspects:
            c = cell[band, a]
            sun = slope_irradiance(met, geometry(h), a, c.alb)
            Q, M = melt(sun, met)                    # (e)
            c.melt(M, Q, sun); c.refreeze(met)       # (e), (f)
            c.settle(met.T); c.alb = albedo(c.alb, S, Q > 0)   # (g), (h)
            c.record_hour(sun, M, R)                 # series for 24 h windows
        if h == snapshot_hour(date): snapshots[date, band] = derive(cells_of_band)   # 5.5
```

### 5.5 Derived quantities at a snapshot (per cell)

D1 Powder run. Walk the cohorts from the top down. A cohort is powder-like if `wet = False`, `crust = none` and `rho <
rho_pmax` (200 kg/m3; HEURISTIC). Before the first powder cohort, non-powder cohorts form a "skin" and are passed if
the skin mass stays `<= m_skin` (6 mm w.e., about 1.5 cm at 400 kg/m3, a breakable layer) and the cohort is not a rain
crust. The run is the contiguous powder-like cohorts after the skin. It ends at the first non-powder cohort below. If
the skin is too thick, or the top is a rain crust, the run is empty.

D2 `powder_depth_cm = 100 * sum(m_i / rho_i)` over the run (vertical depth; slope-normal depth would be 13 % less,
ignored, section 11).

D3 `surface_density_kg_m3` `rho_s` = bulk density `sum m / sum(m/rho)` of the top `n_surf_cm` = 10 cm of the run (if
the run is empty: of the top 10 cm of the pack; null if no cohorts). `wind_affected_fraction` `w10` = mass-weighted
mean `pack` over the top 10 cm of the pack (skin included).

D4 Underneath type: the cohort that ended the run (its crust type, `wet`, `wind_slab` if `pack >= 0.5`, else
`settled`), or `old` if the run reaches the bottom. Ski penetration `Pk_cm = 3464 / rho_run` (SNOWPACK
`compPenetrationDepth`, `0.8 * 43.3 / rho` in metres, rho = mean density of the top 30 cm of the run; read from the
code in research 04, adapted there from Jamieson & Johnston 1998; our use as a bearing measure is HEURISTIC). `r =
min(1, d / Pk)`.

D5 Storm layering index. Take the powder-run cohorts of the newest storm with `pack < 0.5`; need total `>= 5` mm and
`>= 4` cohorts. Split them by mass into bottom and top thirds. Using as-fallen densities `rho0` (so settling does not
fake a trend): `G = (rho_bottom - rho_top) / rho_all`, each a bulk density. `right_side_up` if `G >= 0.15` and
`|rho_bottom - rho_top| >= 15` kg/m3; `upside_down` if `G <= -0.15` and the same difference test; else `none`.
(`G_thr`, `drho_min`: HEURISTIC; research 03 §1.6 defines a similar project index.)

D6 24 h sums at the snapshot for the cell: `sw24` (MJ/m2, from `sw_eff`), `rain24`, eroded `E24`, deposited `D24`.
Hours since snow `hs = h - last_snow_h`. Mean band temperature over 24 h `T24`.

D7 Band summaries (flat-field, as fallen, aspect independent; for `bands_summary`): new snow 24 h = `100 * sum
S_h/rho_new,h` over (t-24, t], 72 h likewise; `new_snow_density` = `sum S / sum(S/rho_new)` over 24 h (null if no
snow); `refill_lift_hours_cm` the same sum over (t, t+7 h] (09:00 to 16:00 local; null beyond data); `temp_min/max`,
`wet_bulb_max`, `rain_mm`, `wind_max_kmh` (3.6 * max `u_b`, sustained), `wind_dir_deg` (at the max-wind hour) over the
local calendar day; `freezing_level_m` mean over the day; `sunshine_h` = hours with DNI >= 120 W/m2 (WMO threshold,
recalled).

## 6. The six components and the score

Each component is a number in [0, 1]. `score = round(100 * product)`. All curves are piecewise linear through the
anchor tables (or the stated formula). All anchors are HEURISTIC unless a source is named. Skier-language bins for
density (light under 70, average 70 to 100, heavy over 120 to 150 kg/m3) are conventions, not physical laws (research
03 §1.1).

**1. depth** from `d` = powder depth (cm): `1 - exp(-d/15)`. d: 0, 5, 10, 15, 20, 30, 45, 60 -> 0, 0.28, 0.49, 0.63,
0.74, 0.86, 0.95, 0.98. Reasoning: a skier on powder skis sinks about `Pk` = 3464/rho cm (43 cm at 80 kg/m3); below
that the base starts to matter, but that interaction is scored in `underneath`, not here. 15 cm is "enough to be fun",
30 cm is "deep".

**2. density** from `rho_s`: table (50, 1.00), (70, 0.97), (100, 0.85), (120, 0.72), (150, 0.50), (200, 0.25), (250,
0.10), (300, 0.05); 1.0 below 50. Monotone non-increasing. It never penalises low density; bottoming-out risk of very
light snow is carried by `depth` and `underneath`. If the run is empty, `rho_s` is taken from the pack; with no
cohorts the component is 0 (the score is 0 anyway through `depth`).

**3. wind**: `(1 - 0.85 w10) * (1 - 0.4 sigma)` with `sigma = E24/(E24 + M_pack)` if `E24 >= 1.0` mm (the cell lost
snow), else 0 (`M_pack` = current pack mass, mm). w10: 0, 0.25, 0.5, 0.75, 1 -> 1, 0.79, 0.58, 0.36, 0.15.

**4. surface**: `s_top * s_sun`. `s_top` by the top cohort: dry and uncrusted 1.0; wet 0.35; sun crust 0.30;
melt-freeze crust 0.20; rain crust 0.15. `s_sun = 1 - 0.5 * clip((sw24 - 1) / 3, 0, 1)` (sun for hours with `T_b >= -8
C` only; 1 MJ/m2 is about 3 mm of melt potential, so 1 to 4 MJ/m2 is a mild to strong sun effect).

**5. layering**: `1` for `none` and `right_side_up`; for `upside_down`: `1 - 0.5 * clip((-G - 0.15)/0.45, 0, 1)` (G
-0.15 -> 1.0, -0.6 -> 0.5). There is no numeric bonus for right-side-up: the factor is capped at 1 and neutral is 1,
so there is no headroom. The flag and the "why" sentence carry it.

**6. underneath**: `1 - p_type * (1 - r)`; `p_type`: unknown 0.15, settled or firm 0.0, wind slab 0.25, sun crust
0.40, melt-freeze crust 0.55, rain crust 0.65, wet 0.35. Unknown gets a neutral-ish 0.85 to 1.0 depending on `r`
(honest "we do not know"), plus the flag. A deep powder (`d >= Pk`) hides any base.

Scale check: great day (30 cm, 80 kg/m3, calm, dry) about 0.75 to 0.85; fine day (20 cm, 100 kg/m3) about 0.6; dust on
crust about 0.1.

### Six worked examples (hand-checked test cases; tolerance +-1 point, +-0.5 cm, +-1 kg/m3)

Common set-up: Alps, lat 45.45, lon 6.98, UTC+1; hour 0 = 2027-01-10 00:00 UTC; snapshot = 09:00 local on 2027-01-14
(index 104) unless stated. Band weather is given directly (output of section 3). `p` is band pressure. Sun in the
examples: `DNI = 750 * sky * cz^0.4`, `DHI = 60 * sky * cz^0.5 + 140 * (1-sky) * cz^0.8` (`cz` = cos zenith; `cloud =
1 - sky`): a generator for the test only, not part of the model. Wind from 300 degrees and sky 0 (overcast) unless
stated. The numbers were produced by a scratch prototype of this document that calls `powder_atlas.physics`; the
implementation must reproduce them.

**Ex 1. Deep cold powder, top band, N aspect.** Snow 18 h (2027-01-13 07:00 to 2027-01-14 00:00 local), `P` 1.5 mm/h,
`T_b` -11.0, RH 95, `p` 780, `u_b` 4; then dry, sky 0.6. `Tw` -11.2, `fs` 1.0. Members at -11 C: Kuchera 47.6, H-P
68.7, Crocus 95.0 -> `rho_new` 68.7 (cohorts 1.5 mm each, 18 cohorts, 27.0 mm). `u_t` = 7.85 > 4: no wind. State: all
cohorts powder, now about 82 to 98 kg/m3 (settling), run `d` = 30.4 cm, `rho_s` 82.4, `Pk` 39.1, `r` 0.777, under
unknown. Components: depth 0.869, density 0.921 (70 -> 0.97, 100 -> 0.85), wind 1, surface 1, layering 1 (one storm,
uniform `rho0`), underneath 0.967 (`1 - 0.15 * 0.223`). **Score 77, `cold_powder`** (`rho_s <= 90`, `T24 <= -5`),
flags none (`d >= 25`). Why: "30 cm of loose snow on top. Light snow (82 kg/m3). It is cold (-11 C), so the snow stays
dry."

**Ex 2. Same storm, S aspect, two sunny days later.** Continue Ex 1 for 48 h: dry, `u_b` 1.5, RH 55, `T_b = -10 + 7
sin(pi (hl-7)/10)` for local hours 7 to 17 (max -3.0 at noon), else -10; sky 0.95 by day. Snapshot 2027-01-16 09:00
(57 h since snow). At 13:00 local day 1: sun zenith 66.9, azimuth 177.4; `DNI` 490; S slope `E_slope` 440 W/m2,
`E_abs` about 75 (alb 0.83); N slope `E_slope` 49, `E_abs` 8. `Tw` -5.9, `h_ex` 9.75, so S `Q = 75 - 57 = 17` W/m2,
`M` 0.19 mm/h; N `Q < 0`. S melts 0.1 to 0.2 mm/h for 3 h a day (1.1 mm in 2 days), wets the top 2 to 3 cohorts, which
refreeze at night (`T < 0`) as `sun` crust (3 cohorts, 4.5 mm, 402 kg/m3, under 6 mm so breakable). N: no melt. **N
cell:** run 20.2 cm, `rho_s` 130.1 (settled), `sw24` 0.19; depth 0.739, density 0.646, underneath 0.967; **score 46,
`settled_powder`**; flag `thin_cover_unknown` (d < 25). **S cell:** top is a sun crust: skin passed; run 16.6 cm,
`rho_s` 132.7, `sw24` 1.71; depth 0.670, density 0.627, surface `0.30 * 0.882` = 0.264, underneath 0.947; **score 11,
`sun_crust`**; flags `sun_affected`, `refrozen`, `thin_cover_unknown`. Why (S): "A thin sun crust sits on top: the sun
melted the surface and it froze again. The snow is dense (133 kg/m3), so it will not feel light. Only 17 cm of loose
snow under the crust. We do not know what is under the snow; with only 17 cm it may be firm or bare in places." Why
(N): "The snow is dense (130 kg/m3), so it will not feel light. Only 20 cm of loose snow on top. This snow fell 2 days
ago and has settled. We do not know what is under the snow; with only 20 cm it may be firm or bare in places."

**Ex 3. Wind-hammered top band.** Snow 10 h (2027-01-13 10:00 to 19:00 local, ending 14 h before the snapshot) at 2.0
mm/h, `T_b` -8, RH 95, `p` 800, `u_b` 3, wind 270; then 14 h dry, `u_b` 10.5, sky 0.3. `rho_new` 70.3 (Kuchera 55.5,
H-P 70.3, Crocus 106.0), 20.0 mm. `u_t(-8)` = 8.20; `s = (10.5 - 8.2)/5 = 0.46`; lee factor: E +1, W -1, N and S 0.
Windward W loses `0.08 * 0.46 * M` of its erodible snow every hour; `eta` 0.85. Totals: eroded 20.5 mm, deposited 17.4
mm, loss 3.1 mm. Pack after 14 h about 0.64 everywhere (`kappa_pack s` = 0.069 per hour). Masses (mm): W 11.8, E 27.2,
N and S 20.0. **W cell (windward):** run 6.5 cm, `rho_s` 182.9, `w10` 0.632, `E24` 8.2 (scoured); depth 0.350, density
0.335, wind `(1 - 0.85*0.632) * (1 - 0.4*0.41)` = 0.387, underneath 0.901 (unknown, `r` 0.34); **score 4,
`wind_affected`**, flags `wind_scoured`, `wind_affected`, `thin_cover_unknown`. **E cell (lee):** a 7.2 mm slab (280
kg/m3) on top is too thick to be skin: run empty, `rho_s` 206.6, `w10` 0.761, depth 0, **score 0, `wind_slab`**, flags
`wind_loaded`, `wind_affected`. **N cell (cross-wind):** run 11.0 cm, `w10` 0.632, `rho_s` 181.6, wind 0.463, score 8,
`wind_affected`. Why (W): "The snow is dense (183 kg/m3), so it will not feel light. Only 6 cm of loose snow on top.
Wind has packed or moved the snow here (63 % of the top 10 cm). Wind has stripped snow from this slope; expect a firm,
thin cover. We do not know what is under the snow; with only 6 cm it may be firm or bare in places."

**Ex 4. Rain to mid-mountain, refreeze, 5 cm on top (dust on crust). Mid band.** `p` 840, wind 300 (rain: 200), `u_b`
3. Storm 1: 20 h at 1.2 mm/h, `T_b` -6, ending 70 h before the snapshot (24 mm). Then dry, -6; sky 0 throughout. Rain:
8 h, 24 to 16 h before the snapshot, `P` 2.0 mm/h, `T_b` +2.0, RH 96: `Tw` 1.73, `fs` 0.137: `R` 1.725 and `S` 0.275
mm per hour (wet cohorts, 178.9 kg/m3). `L` reaches `L_max` 10, `m_wet = 2 + 2*10 = 22` mm: 24 mm of cohorts go wet.
Then `T_b` -5, dry: refreeze after 3 h (`cause_rain` 13.8 >= 2): `rain` crust, 26 cohorts, 23.8 mm at 400 kg/m3 (6
cm). Then 8 h of snow, 0.5 mm/h, `T_b` -6, 5 to 12 h before the snapshot (4.0 mm, `rho_new` 73, now 80 to 87). **Cell
N:** run 4.8 cm (`rho_s` 83.4), ended by the rain crust, `Pk` 41.5, `r` 0.115. depth 0.274, density 0.916, underneath
`1 - 0.65 * 0.885` = 0.425 (all aspects alike: no sun, no wind); **score 11, `dust_on_crust`** (`0 < d < 10`, crust
below); flags `rain_on_snow` (rain24 13.8), `rain_snow_line_near`, `refrozen`. Why: "Only 5 cm of loose snow on top.
That new snow lies on a hard rain crust: expect to feel it. Rain fell on the snowpack in the last day. The rain-snow
line is close to this height. Light snow (83 kg/m3)."

**Ex 5. Upside-down storm, top band, N.** Snow 24 h at 1.2 mm/h, `p` 800, `u_b` 5, RH 95; `T_b` ramps linearly from
-14.4 to -0.5 (end 6 h before the snapshot), then dry at -0.5; sky 0. `rho_new` rises from 68 to 111 kg/m3 (all
members rise with T; Crocus is the highest, so the median is H-P in the cold part and Kuchera or H-P near 0 C: 101 at
-1.1 C, 111 at -0.5 C). 28.7 mm. Thirds by mass: `rho_bottom` 68, `rho_top` 89 as fallen, `rho_all` 79: `G = -0.261`,
difference 21 >= 15: `upside_down`. Run 30.0 cm, `rho_s` 99.2 (top 10 cm). Components: depth 0.864, density 0.853,
layering `1 - 0.5 * (0.111/0.45)` = 0.877, underneath 0.974 (unknown, `r` 0.83). **Score 63, `powder`** (`rho_s` 99.2
> 90). Flags `upside_down`. Why: "Heavier snow sits on top of lighter snow (an upside-down storm), so skis may sink
through. 30 cm of loose snow on top. Light snow (99 kg/m3)."

**Ex 6. Old settled powder in the shade, 4 cold days, mid band N.** `p` 840. Snow 25 h at 1.0 mm/h, `T_b` -9, `u_b` 3,
ending 100 h before the snapshot (snapshot index 200 = 2027-01-18 09:00 local). `rho_new` 69.5 (Kuchera 52.6, H-P
69.5, Crocus 100.0). Then dry, sunny days, `T_b` -12 (night) to -9 (day), `u_b` 2. No melt (`Tw` about -11 at best).
Cohort density after 100 to 125 h: 160 to 176 (`rho_max` 300, `tau` 200 h). Run 14.8 cm, `rho_s` 166.1, `Pk` 20.5, `r`
0.722. depth 0.627, density 0.419 (150 -> 0.50, 200 -> 0.25), underneath 0.958. **Score 25, `settled_powder`**; flag
`thin_cover_unknown`. Why: "The snow is dense (166 kg/m3), so it will not feel light. Only 15 cm of loose snow on top.
This snow fell 4 days ago and has settled. We do not know what is under the snow; with only 15 cm it may be firm or
bare in places." Honest note: real 4-day cold powder is usually lighter than
166. The settling rule (200 h) probably densifies new snow too fast: 38 % in 24 h against
the recalled 10 to 30 % (research 03 §1.5, unsourced). A tuning target (05§5).

## 7. Class decision table and flags

First matching rule wins.

| # | Rule | Class |
|---|---|---|
| 1 | no cohorts: `old` is a crust type / `firm` / `unknown` | that crust class / `firm` / `unknown` |
| 2 | top cohort `wet` | `wet_snow` |
| 3 | top cohort has a crust | `sun_crust`, `melt_freeze_crust` or `rain_crust` by type |
| 4 | `w10 >= 0.6` and flag `wind_loaded` | `wind_slab` |
| 5 | `w10 >= 0.25` or flag `wind_scoured` | `wind_affected` |
| 6 | `0 < d < D_dust` (10 cm) and underneath is a crust | `dust_on_crust` |
| 7 | `d < 2` cm | `firm` |
| 8 | `hs >= 48` h and `d >= 5` cm | `settled_powder` |
| 9 | `rho_s <= 90` and `T24 <= -5` C | `cold_powder` |
| 10 | `rho_s < 120` | `powder` |
| 11 | otherwise | `heavy_powder` |

Day `class` in `index.json` is the class of the best cell. Flags (`flags`):

| Flag | Rule |
|---|---|
| `wind_loaded` | `D24 >= 2.0` mm |
| `wind_scoured` | `E24 >= 1.0` mm and `E24/(E24 + pack mass) >= 0.25` |
| `wind_affected` | `w10 >= 0.25`, or loaded, or scoured |
| `sun_affected` | `sw24 > 1.0` MJ/m2 (the start of the surface penalty) |
| `rain_on_snow` | `rain24 >= 1.0` mm |
| `refrozen` | any cohort or `old` carries a crust type |
| `upside_down`, `right_side_up` | D5 |
| `thin_cover_unknown` | underneath unknown and `d < 25` cm |
| `rain_snow_line_near` | 3.8 |

## 8. Text: why, headline, confidence

### 8.1 `why` (2 to 5 short sentences)

Order: (1) limiting factors, ascending by value, at most 3: a component under 0.75 (layering under 0.95); (1b) the
`settled_powder` sentence if that is the class; (2) flag sentences, at most 2, in the order `wind_scoured`,
`wind_loaded`, `rain_on_snow`, `rain_snow_line_near`, `thin_cover_unknown`; (3) asset sentences: the depth sentence if
its component is at least 0.85, then the density sentence if its component is at least 0.85; (4) the cold context
sentence if room; (5) if fewer than 2 sentences, add the depth and density facts. Drop from the end if the total
passes 5. Tone: plain words, short, no hedging, numbers rounded (cm to whole, kg/m3 to whole), every jargon term
glossed once.

| Key | Template |
|---|---|
| depth < 0.75 | "Only {d} cm of loose snow on top." ("... under the crust." if the top is crusted or wet) |
| density < 0.75 | "The snow is dense ({rho} kg/m3), so it will not feel light." |
| wind < 0.75 | "Wind has packed or moved the snow here ({pct} % of the top 10 cm)." |
| surface: sun crust | "A thin sun crust sits on top: the sun melted the surface and it froze again." |
| surface: melt-freeze | "A melt-freeze crust (snow that thawed, then froze hard) is on top." |
| surface: rain crust | "A hard rain crust is on top: rain soaked the snow, then it froze." |
| surface: wet | "The surface is wet and heavy." |
| surface: sun only | "The sun has warmed this slope, so the surface is getting heavy." |
| layering < 0.95 | "Heavier snow sits on top of lighter snow (an upside-down storm), so skis may sink through." |
| underneath < 0.75 | "That new snow lies on a {hard rain crust / melt-freeze crust / sun crust / wind slab (a hard wind-packed layer)}: expect to feel it." |
| `wind_scoured` | "Wind has stripped snow from this slope; expect a firm, thin cover." |
| `wind_loaded` | "Wind has loaded snow onto this slope: a hard, dense layer (wind slab) lies on top." |
| `rain_on_snow` | "Rain fell on the snowpack in the last day." |
| `rain_snow_line_near` | "The rain-snow line is close to this height." |
| `thin_cover_unknown` | "We do not know what is under the snow; with only {d} cm it may be firm or bare in places." |
| `right_side_up` | "The storm got lighter as it went on (right-side-up), which helps float." |
| class `settled_powder` | "This snow fell {n} days ago and has settled." (`n` = hs div 24) |
| asset depth | "{d} cm of loose snow on top." |
| asset density (bins by `rho_s`) | density bins: <= 70 "Very light snow ({rho} kg/m3).", <= 100 "Light snow", <= 130 "Medium-weight snow", else "Heavy, dense snow" |
| cold context | if `T24 <= -8` and no other sentence about temperature: "It is cold ({T} C), so the snow stays dry." |

### 8.2 Day `headline`

From the best cell of the day (highest score; ties: higher band, then N, NE, ...). Score 60 or more: "{Band} {aspect}
slopes have the best snow: {d} cm of {light|medium} powder{, with a caveat}." Caveat = the first limiting phrase under
0.9, if any. Score 30 to 59: "Mixed day: the best snow is on {band} {aspect} slopes ({d} cm, {class phrase})." Under
30: "No good powder: {top limiting phrase of the best cell}." Prefix "Uncertain: " when confidence is `low`. Past
days: past tense. Examples: "Top N slopes have the best snow: 30 cm of light powder." (Ex 1); "No good powder: rain
crust under a dusting of new snow." (Ex 4).

### 8.3 Day `confidence` (D8; HEURISTIC thresholds)

Window `W` = (snapshot - 24 h, snapshot + 7 h]. Lead `L` = hours from `fetched_at` to the snapshot (0 for past days).

- Lead points: past day 1; `L <= 24` 2; `<= 72` 1; `<= 120` 0; else -1.
- Precipitation agreement (high-resolution model vs IFS, `precip_by_model_mm`, sum over
  `W`): `delta = |P1 - P2| / max(P1, P2)`. `good` (+1) if `max < 1` mm or `delta <= 0.3`;
  `ok` (0) if `<= 0.6`; else `bad` (-1).
- Temperature agreement (`temp_by_model_c` reduced to the mid band with 6.5 K/km and each
  model's own cell height): `D_T` = max over hours of `W` with `P >= 0.1` mm of the
  absolute difference. "Critical" if the mid band `|T_b| <= 2` C in any such hour. `good`
  (+1) if not critical or `D_T <= 1.5` K; `bad` (-1) if critical and `D_T > 3` K; else
  `ok` (0). Phase disagreement hours (3.7) count as `bad` if there are 3 or more.
- Single model for the whole window: agreement points 0, and confidence is capped at `medium`.
- Sum: `>= 3` high, `>= 1` medium, else low. Any long data gap (section 2) forces `low`.
- Example: lead 30 h (1), precipitation `delta` 0.2 (+1), temperature critical with `D_T` 2 K (0): total 2, `medium`.

## 9. Regional context (explanation only, never in the score)

From research 08 §E, shown as small "context" lines on the resort day, each a 0 to 1 ramp `clip((x-a)/(b-a), 0, 1)`
from the profile in `ResortForecast`.

| Feature | Definition | Source status |
|---|---|---|
| `cold_outbreak_strength` (Japan) | mean of `ramp(T500, -24 -> -36)`, `ramp(T700, -12 -> -24)`, `ramp(T850, -4 -> -14)` | midpoints from the JMA Fukuoka briefing (VERIFIED, agency slides); ramp ends and the mean are guesses |
| `inland_reach` (Japan) | `ramp(U_BL, 6 -> 14)`, `U_BL` = mean 925/850/700 hPa wind | anchors from Veals et al. wind bins 8.8 and 16.4 m/s (VERIFIED); mapping is a guess |
| `flow_vs_sector` | angular distance of the 850 hPa (Japan) or 700 hPa (France) wind direction to the resort's favourable sector, ramp over 30 degrees | per-resort sector tables (research 08 §E10): ALL expert guesses |
| `nw_flow_index`, `retour_dest_flow` (France) | research 08 E6, E7 without the "low near the Balearics" term (needs extra data) | all thresholds guesses |
| `snow_level_m` | min of the lowest height with `Tw = +1 C` and `iso0 - 300 m` (Meteo-France rule of thumb, VERIFIED partial), shown with +-150 m | rule of thumb |

Sector tables are config (`registry/regional_sectors.json`, new), each entry tagged `expert_guess`. Wording is "setup
favours X", never an amount. Left out in v0: JPCZ, south-coast low, foehn, juhyo, satoyuki/yamayuki labels
(multi-point or unsourced thresholds).

Learning favourable sectors from history (future work, 05§3): per resort, take archived precipitation at the grid cell
and the 850 hPa (Japan) or 700 hPa (France) wind direction; bin by 30-degree sector on days with `T850` below the snow
limit; ratio of the sector mean to the all-sector mean, bootstrapped by season; call a sector favourable when the
lower 90 % bound is above 1.2. Compare with the expert tables and with SNOTEL or AMeDAS snowfall by sector. Needs at
least 5 winters.

## 10. Parameters

"Tuned by" names a section of `05_evaluation_plan.md`. Literature rows are VERIFIED per the research 03 and 04 addenda
unless the source says "recalled".

| Name | Value | Unit | Source | Plausible range | Tuned by |
|---|---|---|---|---|---|
| `level_margin_m`; lapse clamp dT/dz | 50; -9.8, +3.0 | m; K/km | HEURISTIC | 0 to 200; -9.8 to -3, 0 to 5 | 05§2 |
| `w_base`, `w_mid`, `w_top` | 0, 0.5, 1 | - | HEURISTIC | 0 to 1 | 05§2 |
| Magnus A, B, C; psychrometer A | 6.1094, 17.625, 243.04; 6.6e-4 x (1 + 1.15e-3 Tw) | hPa, -, C; 1/K | Alduchov & Eskridge 1996; WMO guide; both recalled | - | 05§2 |
| Wang a, b, c; Jennings alpha, beta, gamma | 6.99e-5, 2, 3.97; -10.04, 1.41, 0.09 | -, 1/K, C | Wang 2019; Jennings 2018 | - | 05§2 |
| `rain_snow_line` fs band, min P | 0.1 to 0.9, 0.1 | -, mm | HEURISTIC | 0.05 to 0.2 | 05§2 |
| `precip_scale_band` | 1, 1, 1 | - | HEURISTIC hook | 0.8 to 1.5 | 05§3 |
| `eps_snow`, `rain_min` | 0.1, 0.2 | mm | HEURISTIC | 0.05 to 0.5 | 05§3 |
| `storm_gap_h` | 6 | h | HEURISTIC | 3 to 12 | 05§5 |
| Kuchera break, slopes; SLR clip | 271.16, 2 (warm), 1 (cold); 4, 30 | K, -, - | Rosenow 2023; Veals 2025; clip HEURISTIC | - | 05§1 |
| Hedstrom-Pomeroy a, b, c | 67.92, 51.25, 2.59 | kg/m3, kg/m3, C | Hedstrom & Pomeroy 1998 via Helfricht 2018, VIC | - | 05§1 |
| Crocus a, b, c, min | 109, 6, 26, 50 | kg/m3 | Vionnet 2012 Eq. 1 | - | 05§1 |
| `u_dens_cap`; density clip | 8; 30, 250 | m/s; kg/m3 | HEURISTIC | 5 to 15 | 05§1 |
| `Tw_wet`; `L_wetfall`, `L_max` | 0.0; 1.0, 10 | C; mm | HEURISTIC | -1 to 1; 0.5 to 2, 5 to 20 | 05§4 |
| `m_act0`, `k_wet` | 2, 2 | mm w.e., - | HEURISTIC | 1 to 4, 1 to 5 | 05§4 |
| wind threshold A, B, C | 9.43, 0.18, 0.0033 | m/s | Li & Pomeroy 1997 via Gadde & van de Berg 2024 | - | 05§4 |
| `u_range`, `f_erode` | 5, 0.08 | m/s, 1/h | HEURISTIC | 3 to 8; 0.02 to 0.2 | 05§4 |
| `kappa_pack`, `rho_wp`, `eta` | 0.15, 280, 0.85 | 1/h, kg/m3, - | HEURISTIC; slab range recalled | 0.05 to 0.3; 250 to 400; 0.6 to 1 | 05§4 |
| `erodible_age_h`, `rho_pmax` | 72, 200 | h, kg/m3 | HEURISTIC | 24 to 120; 150 to 250 | 05§4 |
| `h0`, `h1`, `u_cap` | 6, 2.5, 10 | W/m2/K, same per m/s, m/s | HEURISTIC | 3 to 12, 1 to 4, 6 to 15 | 05§4 |
| `q_melt_min` | 0 | W/m2 | HEURISTIC; lab anchor 100 to 150 (Ozeki & Akitaya 1998) | 0 to 150 | 05§4 |
| latent heat; slope `b` | 0.334; 30 | MJ/kg; deg | FSM2 docs; contract | - | - |
| `melt_wet_min`, `N_rf` | 0.1, 3 | mm/h, h | HEURISTIC | 0.05 to 0.3; 2 to 6 | 05§4 |
| night refreeze: cloud, T | 0.4, 1.5 | -, C | HEURISTIC | 0.2 to 0.7; 0 to 3 | 05§4 |
| `crust_min`, `R_rain_crust`, `rho_crust`, `m_skin` | 0.3, 2.0, 400, 6 | mm, mm, kg/m3, mm w.e. | HEURISTIC | 0.1 to 1; 1 to 5; 350 to 500; 3 to 10 | 05§4 |
| settling tau, rho_max cold, melt | 200, 300, 500 | h, kg/m3 | Essery 2015 Eq. 19 | tau 100 to 400 | 05§5 |
| albedo min, max, tau cold, tau melt, S_alpha; `alb0` | 0.5, 0.85, 1000, 100, 10; 0.70 | -, -, h, h, kg/m2; - | Essery 2015 Eq. 10 (max from FSM2 code); `alb0` HEURISTIC | `alb0` 0.55 to 0.8 | 05§5 |
| `n_surf_cm`, `D_dust`, `D_unknown` | 10, 10, 25 | cm | HEURISTIC | 5 to 15; 5 to 20; 15 to 40 | 05§5 |
| `Pk` constant | 3464 (= 0.8 x 43.3 x 100) | cm kg/m3 | SNOWPACK code, adapted from Jamieson & Johnston 1998 | - | 05§5 |
| layering: min SWE, min cohorts, `G_thr`, `drho_min`, penalty | 5, 4, 0.15, 15, 0.5 over G -0.15 to -0.6 | mm, -, -, kg/m3, - | HEURISTIC | - | 05§5 |
| depth scale; density table; wind penalties | 15; see 6; 0.85, 0.4 | cm; -; - | HEURISTIC | 10 to 25 | 05§5 |
| `s_top`: wet, sun, mf, rain; sun term `T_min`, ramp, max cut | 0.35, 0.30, 0.20, 0.15; -8, 1 to 4, 0.5 | -, C, MJ/m2 | HEURISTIC | - | 05§4, 05§5 |
| `p_type` table | see 6 | - | HEURISTIC | - | 05§5 |
| flag limits: `E24` min, `D24`, scour share | 1.0, 2.0, 0.25 | mm, mm, - | HEURISTIC | - | 05§4 |
| class cuts: settled age, `cold_powder` rho and T, heavy rho | 48, 90 and -5, 120 | h, kg/m3, C | HEURISTIC | - | 05§5 |
| confidence points and cuts (8.3); sunshine threshold | -; 120 | -; W/m2 | HEURISTIC; WMO definition, recalled | - | 05§3 |

## 11. Known limitations and failure modes

- **Coarse precipitation.** One grid cell (2.5 to 25 km) feeds every band. Mountain
  snowfall is probably under-forecast, base snowfall over-forecast, and storm timing errors
  of 3 to 6 hours matter at the 09:00 snapshot. The score is only as good as the model's
  QPF (05§3 measures it).
- **No orographic or aspect precipitation, no sub-grid wind.** One wind direction for the
  whole resort; the top band's winds are model free-air winds, not ridge measurements.
- **No terrain shading, no longwave, no overnight radiative surface model.** A slope in
  shade still gets "direct" sun in the maths. The melt test (5.3 e) is one heuristic energy
  balance, probably too eager (lab condition is a net surplus of 100 to 150 W/m2; ours is 0).
- **Old surface unknown.** At t0 we know nothing below the new snow; `underneath` uses a
  neutral value plus a flag. A cell with no snow in 7 days scores about 0.
- **Reference slope 30 degrees for all.** Depth is vertical, not slope-normal (13 % less at
  30 degrees). Real runs are steeper or flatter.
- **Settling is probably too fast for new powder** (FSM relaxation, 200 h): +38 % in 24 h vs
  a recalled 10 to 30 %. Four-day-old shade powder (Ex 6) scores low for this reason.
- **Density members disagree** (Kuchera 48 vs Crocus 95 at -11 C). The median is robust, not
  accurate; no riming, sea-effect or dendritic-zone term. Japan wet snow is untested; Alps
  and Japan labels are scarce (research 03 §7).
- **Wet-bulb and snow fraction.** The Wang sigmoid is a station fit; on gridded precipitation
  and band temperatures its bias near `Tw` 0 to 2 C (the zone that matters) is unknown.
- **Crust and wind rules are all HEURISTIC** with no literature thresholds. Treat the crust
  and wind classes as hypotheses until 05§4 reports; Japan has no open surface labels.
- **Hourly cohorts.** Crusts mark whole 1 to 3 mm cohorts: thickness is quantised.
- **Product of six is a design choice, not a measured law.** Components overlap (`depth` and
  `underneath` both react to thin cover; `wind` and `density` both react to packing) and one
  bad component can push the score near 0. The ski diary (05§5) is the check.
- **Forecast lead.** Past days use archived forecasts, not analyses (research 01 §9).
  Precipitation beyond day 3 comes from IFS at 25 km. Confidence (8.3) is a heuristic, not
  a calibrated probability.
- **Sub-hourly events are ignored:** snow that falls and melts within an hour, gusts below the
  threshold, intermittent sun.
