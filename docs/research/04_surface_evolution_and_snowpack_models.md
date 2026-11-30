# 04 — Snow-surface evolution and simple snowpack modelling options

Status: research note, written 2026-11-30.

Evidence labels used throughout:
- **VERIFIED** = the page was fetched and read on 2026-11-30 (access date 2026-11-30).
- **[unverified — recalled]** = from memory of the literature; the reference exists to the best of my knowledge but was not re-read today. Details (page numbers, exact constants) must be checked before they go into code or user-facing copy.
- **[heuristic]** = no literature source; a tunable engineering choice.
- Constants that could not be confirmed are given as a symbol with the defining source named; do not hard-code them from this note.

**Update 2026-11-30 (verification pass):** a second pass read the primary/open sources for the constants; results are in the "Verification addendum (2026-11-30)" at the end, and affected passages are marked "VERIFIED 2026-11-30" or "CORRECTED" in place. Where this note and the addendum disagree, the addendum wins.

A caveat on verification coverage (original pass): in this session only five items were actually read (SNOWPACK repository page and licence file, FSM2 repository, Crocus/SURFEX paper abstract, FSM 1.0 paper abstract). Several other URLs tried (Raleigh 2013 on HESS, Vionnet/Essery follow-ups, snowpat, LAWIS, regObs Swagger, SnowPilot) returned 404/403 or empty Swagger shells and so remain recalled. Everything not marked VERIFIED must be treated as a lead, not a fact.

---------------------------------------------------------------------

## 0. Summary and recommendations

1. **Do not run a full snowpack model in v1.** Build a light, rule-based "surface-state machine" per (resort, band, aspect), driven by hourly NWP point output. SNOWPACK (LGPL-3, VERIFIED) and FSM2 (MIT, VERIFIED) are credible later upgrades, run as an external process or as a re-implemented subset.
2. **Minimal state vector per cell**: new-snow cohort list (each: depth, density, age, formation temperature, wind-affected flag), surface type (cold dry / wind-affected / slab / sun-crust / melt-freeze crust / rain crust / wet), liquid-water or crust flag, positive degree-hours (PDH) since last snowfall, absorbed shortwave since last snowfall, hours of cold-clear-calm (faceting/hoar) exposure, a wind-exposure index (static, plus dynamic wind-load).
3. **Settling**: exponential/Anderson-type densification of each cohort (form: d rho/dt = rho * c1 * exp(-c2 (T0 - T)) * exp(-c3 max(rho-150,0)) plus an overburden term). Constants are in Anderson (1976), recalled, flagged below. Output: current depth and density of a "20 cm fell 36 h ago" cohort.
4. **Surface temperature**: use Tsurf ~ min(0 C, T_dewpoint) as the cheap first guess (Raleigh et al. 2013, recalled), with a clear-sky radiative-cooling correction and an absorbed-shortwave warming term (heuristic). Declare "melting surface" when estimated Ts >= -0.5 C [heuristic] or when absorbed shortwave exceeds a melt-energy budget.
5. **Slope radiation** by standard solar geometry (cos i = cos z cos b + sin z sin b cos(phi_s - gamma)), direct from DNI x cos i, diffuse isotropic (Liu-Jordan), plus albedo-reflected term. These are textbook (recalled; no model-specific constants). Terrain shading: horizon angle per cell from DEM (a later refinement).
6. **Crust classes** come from the history of (a) positive energy at the surface during the day followed by (b) refreeze at night (Ts < 0 from clear sky or air temp < 0). Rain crust: rain on snow with T_wb near/above threshold, then freeze. Literature gives mechanisms but **not** universal numeric thresholds; the thresholds table in section 5.3 marks these as heuristic.
7. **Wind**: use the Li & Pomeroy (1997) threshold form u_t(T) for dry snow (quadratic in air temperature; recalled constants) with NWP 10 m wind, scaled to ridge-top by an exposure factor [heuristic]; aspect relative to wind direction gives lee-loading (+) vs windward scour (-). Winstral Sx-type indices need a DEM (later).
8. **Rain-snow / band temperature**: partition on wet-bulb temperature (around 1.0-1.5 C range in the literature, recalled), downscale temperature with pressure-level temperatures interpolated to the band elevation rather than a fixed 6.5 K/km; handle inversions explicitly.
9. **Ski quality indices**: no standard published "powder quality" index exists that I could verify. SNOWPACK outputs ski penetration (Pskier-type, from Jamieson & Johnston 1998 / Lehning et al. 2002, recalled), and bulletins use informal surface descriptors. Our class set is therefore our own; validate against reports (section 4).
10. **Validate first**: (i) rain/snow phase and freezing-level vs reports, (ii) crust presence on sunny aspects after warm-clear days (regObs surface observations + resort reports), (iii) wind-affected vs sheltered, (iv) settling of new snow against measured HS/HN.
11. **Nightly SNOWPACK/FSM2 is realistic later**: ~40 resorts x 3 bands x 4-8 aspects = ~500-1000 1-D columns; 1-D models of this kind run in seconds per season-column (recalled; benchmark before committing). The hard parts are forcing quality (NWP precipitation, no observed radiation), spin-up/state persistence, and bias in precipitation — not CPU.
12. **Licensing**: calling a GPL/LGPL binary as a separate process keeps an MIT repo clean; copying code (or linking statically/derivative) does not. Equations from papers are fine to re-implement. FSM2 is MIT (VERIFIED), so it can be vendored.

---------------------------------------------------------------------

## 1. Survey of existing snowpack models

### 1.1 Summary table

| Model | What it is | Licence | Run / borrow / ignore | Confidence |
|---|---|---|---|---|
| SNOWPACK (SLF) | Multi-layer, physically based snow + land-surface model; avalanche-warning heritage; C++ | LGPL-3 (VERIFIED: `License.txt` in repo is LGPL v3) | **Run later** as external binary; borrow equations/ideas now | high on licence; model features recalled |
| Crocus / SURFEX (Météo-France/CNRM) | Detailed multi-layer snow model with grain-type tracking; Fortran in SURFEX | Licence not verified; SURFEX is distributed under CeCILL-C [unverified — recalled] | **Borrow equations only**; do not run | medium |
| FSM / FSM2 (Essery) | Factorial snow model, simple, switchable physics, Fortran | **MIT** (VERIFIED, FSM2 repo) | **Run later or vendor** — best fit | high |
| SnowModel (Liston & Elder) | Distributed snow modelling system (MicroMet, EnBal, SnowPack, SnowTran-3D, SnowAssim) | not verified | **Borrow** SnowTran-3D ideas/equations; ignore running | low |
| Snow-17 (Anderson 1973) | Conceptual temperature-index snow model (hydrology, NWS) | public-domain-ish US-government code [unverified — recalled] | **Borrow** (degree-day, rain/snow, ripening, negative heat) | medium |
| GEOtop | Distributed hydrological model with snow module | GPL-3 [unverified — recalled] | ignore | low |
| CryoGrid | Permafrost/ground thermal model with snow scheme (MATLAB) | not verified | ignore | low |
| ESCROC | Ensemble of Crocus configurations (uncertainty) | part of Crocus/SURFEX | **Borrow concept** (ensemble spread to express uncertainty) | medium |
| MeteoIO (SLF) | Pre-processing library for meteorological data (interpolation, filters, radiation on slopes) | LGPL-3 [unverified — recalled] | **Borrow ideas** for slope radiation/preprocessing | low |
| snowpat / snowpylot / "snowpacktools" | Python helpers to read SNOWPACK/SnowPilot formats | unverified | ignore for production; may help validation parsing | low |
| MetSim (Bennett et al.) | Python meteorological disaggregation (daily -> sub-daily, MTCLIM-style) | unverified | ignore (we already have hourly NWP) | low |
| NIED SNOW / SMAP (Japan) | Japanese multi-layer snow models (e.g. "SNOW" by NIED/Hirashima; SMAP by Niwano et al. 2012) | unverified | borrow concepts for maritime/heavy-snow (high density, rain-on-snow) | low |

### 1.2 SNOWPACK

- **VERIFIED**: the SLF GitLab repository (https://gitlabext.wsl.ch/snow-models/snowpack, accessed 2026-11-30) describes SNOWPACK as "a multi-purpose snow and land-surface model" that models mass and energy exchange between snow and atmosphere, optionally with vegetation and soil. The repository's `License.txt` (https://gitlabext.wsl.ch/snow-models/snowpack/-/raw/master/License.txt, accessed 2026-11-30) is the **GNU LGPL v3**.
- Reference papers [unverified — recalled]: Bartelt, P. and Lehning, M. (2002) "A physical SNOWPACK model for the Swiss avalanche warning. Part I: numerical model", Cold Regions Science and Technology 35(3), 123-145; Lehning, M., Bartelt, P., Brown, B., Fierz, C., Satyawali, P. (2002) Parts II (snow microstructure) and III (meteorological forcing, thin layer formation and evaluation), CRST 35, 147-167 and 169-184. Lehning et al. 1999 for the earlier description.
- Inputs [unverified — recalled; check the SNOWPACK docs]: air temperature, relative humidity, wind speed (+ direction optional), incoming shortwave (or reflected), incoming longwave or cloudiness proxy, precipitation amount (or HS/HNW), optionally surface temperature; ini-file configuration; a station/point `.sno` initial-state file. Slope handling: **VERIFIED 2026-11-30** from source: `snowpack/DataClasses.cc` has per-slope sectors (`SnowStation` initialised per exposition sector, ~line 2507) and `CurrentMeteo::radiationOnSlope` (~lines 3706-3716, uses `sun.position.getHorizontalOnSlope(azimuth, slope_angle, ...)`), i.e. virtual slopes driven by one flat-field forcing. Minimum forcing VERIFIED from https://snowpack.slf.ch/doc-release/html/requirements.html (v3.7.0): TA, RH, VW, ISWR and/or RSWR (or NET_SW), ILWR and/or TSS (ILWR may be parametrised via MeteoIO data generators if ISWR exists), PSUM and/or HS, plus ground temperature TSG or geothermal flux; optional PSUM_PH (liquid fraction). Ski penetration: SNOWPACK computes the skier penetration depth Pk in `snowpack/StabilityAlgorithms.cc::compPenetrationDepth` (lines ~495-537; "adapted from Jamieson & Johnston 1998") as `Pk = min(0.8*43.3/rho_mean_top30cm, depth - crust top)` (m, mean density of the top 0.3 m); used internally by the skier stability index in `Stability.cc` (line 161). I did not verify that it is exposed as a named output column.
- Outputs of interest: layered density, temperature, grain type/size (Fierz et al. classification), liquid water content, hardness, ski penetration depth, stability indices (Lehning et al. 2002; Jamieson & Johnston 1998 for Pskier) — all [unverified — recalled].
- Could it run nightly for ~40 resorts x aspects? Yes in principle: ~500-1000 independent 1-D columns, each a hindcast-from-season-start plus a few days' forecast. 1-D SNOWPACK is cheap (seconds to a minute per season-column on one core; benchmark). The cost is operational: state persistence, forcing preparation, config management, binary distribution (C++ build), and bias correction of NWP precipitation. Treat as phase 2 or 3.
- **Licence implication**: LGPL-3 allows calling the unmodified executable (separate process) from an MIT project. Linking its library from our own code makes our combined work subject to LGPL relinking conditions; copying its source into our repo requires keeping it under LGPL and marking it. Simplest: run as a subprocess in the nightly job, distribute no SNOWPACK code, document the dependency.
- Verdict: **run later (subprocess)**; borrow equations now.

### 1.3 Crocus / SURFEX

- **VERIFIED**: Vionnet, V., Brun, E., Morin, S., Boone, A., Faroux, S., Le Moigne, P., Martin, E., Willemet, J.-M. (2012) "The detailed snowpack scheme Crocus and its implementation in SURFEX v7.2", Geoscientific Model Development 5, 773-791, https://doi.org/10.5194/gmd-5-773-2012 (accessed 2026-11-30). The abstract states Crocus has run operationally for avalanche forecasting in the French mountains for ~20 years and can be run standalone or coupled in SURFEX; demonstrations at Col de Porte, Grandes Rousses (complex terrain), Dome C.
- Borrowable: viscosity-based compaction, grain-type metamorphism laws (dendricity/sphericity), albedo and shortwave absorption in spectral bands, wind-drift of the surface layers (Guyomarc'h & Merindol 1998; Vionnet et al. 2012) — [unverified — recalled] details.
- Licence: SURFEX/Crocus distribution licence not verified. [unverified — recalled: CeCILL-C]. Treat as "do not vendor". Running requires the SURFEX build — heavy for our purposes.
- Verdict: **borrow equations; do not run**. Ensemble ESCROC (Lafaysse et al. 2017, The Cryosphere 11, 1173-1198 [unverified — recalled]) is worth citing as the justification for expressing uncertainty.

### 1.4 FSM / FSM2

- **VERIFIED**: Essery, R. (2015) "A factorial snowpack model (FSM 1.0)", Geoscientific Model Development 8, 3867-3876, https://gmd.copernicus.org/articles/8/3867/2015/ (accessed 2026-11-30). Open-source model of snow on the ground with five processes (solar radiation absorption, heat conduction, snow compaction, heat exchange with the air, meltwater retention and refreezing), each with two complexity levels, giving 32 configurations; tested with one winter of alpine data.
- **VERIFIED**: FSM2 repository https://github.com/RichardEssery/FSM2 (accessed 2026-11-30): MIT licence; Fortran; physics options chosen at compile time (preprocessor); can simulate several points; namelist + text met-driving file (example Alptal). Extends FSM with more options including forest canopy.
- Inputs [VERIFIED from repo example, detail recalled]: text meteorological driving data with the usual variables (temperature, humidity, wind, pressure, shortwave, longwave, rain, snow). **VERIFIED 2026-11-30**: FSM2 has no slope/aspect concept (no slope or aspect variable in `src/*.F90` or `docs/FSMuser.tex`; shortwave enters as `SW` or `Sdir`/`Sdif` forcing, optional `SWPART 1` direct/diffuse split using `lat` and `noon`), so slope-corrected irradiance must be supplied by us as forcing. FSM2 `src/SOLARPOS.F90` implements the NOAA/Spencer Fourier solar-position series.
- Verdict: **best candidate to vendor or run**; MIT licence has no copyleft problem. Its small number of layers (compaction option, albedo option, liquid-water option) matches our "light, transparent" brief. Good for validating our rule model offline too.

### 1.5 Others (all unverified — recalled)

- **SnowModel**: Liston, G.E., Elder, K. (2006) "A distributed snow-evolution modeling system (SnowModel)", Journal of Hydrometeorology 7(6), 1259-1276 [recalled]. SnowTran-3D: Liston & Sturm (1998) "A snow-transport model for complex terrain", Journal of Glaciology 44(148), 498-516 [recalled]. Borrow transport-threshold and saltation/suspension ideas.
- **Snow-17**: Anderson, E.A. (1973) NOAA Technical Report NWS 14, "National Weather Service River Forecast System — Snow Accumulation and Ablation Model" [recalled]. Borrow: rain-snow partition, melt factor seasonality, negative heat storage, liquid water holding capacity ("ripening").
- **Anderson (1976)** NOAA Technical Report NWS 19, "A point energy and mass balance model of a snow cover" [recalled] — the origin of the compaction constants quoted in section 2.1.
- **GEOtop** (Rigon et al. 2006; Endrizzi et al. 2014, GMD 7, 2831-2857 [recalled]) and **CryoGrid** (Westermann et al. 2023, GMD [recalled]): research frameworks, too heavy; ignore.
- **Python packages**: `snowpylot` (SnowPilot XML parsing), `snowpat` (SLF Python tool for SNOWPACK file formats), `MetSim` (Bennett et al. 2020, JOSS?), "AWSOME" (could not identify with confidence — treat as unknown). None would be a core dependency; useful for validation data handling.
- **Japanese**: NIED "SNOW" model (Hirashima et al., [recalled, details uncertain]) and SMAP (Niwano et al. 2012 [recalled]): relevant to Japan resorts (heavy, maritime, rain-on-snow risk), but not needed for v1.

### 1.6 Licence rules of thumb for an MIT repo

- Re-implementing an *equation from a paper* is not copying code; cite the paper.
- Calling a GPL/LGPL executable as a subprocess: generally fine; keep its source out of the repo; document how to install.
- Vendoring LGPL/GPL source into the MIT repo: not fine without relicensing the combined work.
- MIT-licensed FSM2 can be vendored with its LICENSE preserved.
- I am not giving legal advice; confirm before shipping.

---------------------------------------------------------------------

## 2. Process-by-process parameterisation

Notation: T_a air temperature (C), T_s snow-surface temperature (C), T_d dew point, T_w wet-bulb, u 10 m wind (m/s), rho snow density (kg/m3), h depth (m), SW_dir_n DNI (W/m2), SW_dif diffuse horizontal (W/m2), G global horizontal, z solar zenith, b slope angle, gamma slope azimuth (from north, clockwise), phi_s solar azimuth, i incidence angle.

### 2.1 New-snow settling / compaction

**Physical picture** [unverified — recalled]: Fresh snow densifies by (a) destructive metamorphism of dendritic crystals (fast, temperature-dependent, first ~1-2 days), (b) overburden compaction under the weight of snow above (slower), (c) wind packing (surface only), (d) wet compaction when liquid water present.

**Anderson (1976) form (SNTHERM/Snow-17 family)** [form: VERIFIED 2026-11-30 via CLM5 tech-note source and FSM2 source; the symbolic block below is generic, use the verified constants in the next bullet and the addendum; the original Anderson report was not read]:

```
(1/rho) d rho/dt |_metamorphism = c1 * exp(-c2 * (T0 - T)) * exp(-c3 * max(rho - rho_d, 0))      [1/s]
(1/rho) d rho/dt |_overburden   = P_load / eta                                                    [1/s]
eta = eta0 * exp(c4 * (T0 - T) + c5 * rho)                                                         [Pa s]
```

- T0 = 0 C (273.15 K); T = layer temperature (C or K, consistent); P_load = weight of overlying snow (Pa) = g * sum(m_above).
- **CORRECTED 2026-11-30** (the recalled constants above were wrong in form and value; see the Verification addendum for the verified equations). Verified Anderson-type constants as implemented in CLM5 (source: CTSM `doc/source/tech_note/Snow_Hydrology/CLM50_Tech_Note_Snow_Hydrology.rst`, Eqs. 8.43-8.46): destructive metamorphism `CR1 = -c3*c1*c2*exp(-c4*(Tf - T))` with c3 = 2.777e-6 s^-1, c4 = 0.04 K^-1, c1 = 1 for rho <= 175 kg/m3 else exp(-0.046*(rho - 175)), c2 = 2 if liquid water > 0.01 else 1; overburden `CR2 = -P_s/eta`, `eta = f1*f2*eta0*(rho/c_eta)*exp(a_eta*(Tf - T) + b_eta*rho)`, eta0 = 7.62237e6, a_eta = 0.1 K^-1, b_eta = 0.023 m3/kg, c_eta = 450 kg/m3 (CLM5; Crocus uses 250), f2 = 4. FSM2 option DENSTY 2 uses a different Anderson-derived parametrisation (c1 = 2.8e-6 s^-1, exp((T-Tm)/23.8), (rho-150)/21.7, eta0 = 3.7e7 Pa s, exp(-(T-Tm)/12.4 + rho/55.6)). The primary Anderson (1976) report was NOT read.

**Crocus viscosity form** [VERIFIED 2026-11-30, Vionnet et al. 2012 Eqs. 5-9 read in the full text]: `(1/D) dD/dt = -sigma/eta` with sigma_i = g*cos(slope)*sum_{j<i}(rho_j*D_j) (top layer: half its own weight) and `eta = f1*f2*eta0*(rho/c_eta)*exp(a_eta*(Tfus - T) + b_eta*rho)`, eta0 = 7.62237e6 kg s-1 m-1, a_eta = 0.1 K-1, b_eta = 0.023 m3 kg-1, c_eta = 250 kg m-3, f1 = 1/(1 + 60*W_liq/(rho_w*D)), f2 = min(4, exp(min(g1, gs - g2)/g3)) (g1 = 0.4 mm, g2 = 0.2 mm, g3 = 0.1 mm). More complex than needed (needs layer stack and grain size).

**FSM option** [VERIFIED 2026-11-30, Essery 2015 Sect. 2.3.3 / Eq. 19 and FSM2 `src/SNOW.F90` lines 229-256]: the simple option (`DENSTY 1`) relaxes layer density toward rho_max with timescale tau_rho = 200 h (no overburden term); `DENSTY 2` is the Anderson-type overburden + thermal metamorphism scheme (constants in the addendum). Correction to the earlier text: the two FSM compaction options are age-relaxation vs overburden/metamorphism, not "constant rate vs viscosity".

**VERIFIED 2026-11-30 simplest scheme = FSM2 `DENSTY 1` / Essery (2015) Eq. 19**: `d rho/dt = (rho_max - rho)/tau_rho`, tau_rho = 200 h, rho_max = rho_cold = 300 kg/m3 for T < 0 C and rho_melt = 500 kg/m3 for T >= 0 C, fresh snow rho_f = 100 kg/m3 (FSM default; Crocus instead gives rho_new = 109 + 6*(Ta - 273.15) + 26*sqrt(U), min 50 kg/m3, Vionnet 2012 Eq. 1). The proposal below has exactly this form; its constants are now sourced (see addendum).

**Simple v1 proposal (form VERIFIED as FSM2 DENSTY 1; constants below were originally heuristic)**:

```
For each snowfall cohort k with depth d_k (m), density rho_k (kg/m3), temperature T_k:
  tau_k = tau_ref * exp(+a * (T_k - T_ref))         # settling time constant, longer when colder
  rho_k(t+dt) = rho_max - (rho_max - rho_k(t)) * exp(-dt / tau_k)       # relax toward rho_max
  d_k = m_k / rho_k                                  # mass m_k (kg/m2) conserved
```

- m_k = d_k0 * rho_k0 where initial density rho_new = f(T_a, u) at snowfall. Mass conserved, depth derived.
- Initial new-snow density: VERIFIED 2026-11-30 Crocus (Vionnet 2012 Eq. 1): `rho_new = 109 + 6*(Ta - 273.15) + 26*sqrt(U)` kg/m3 (Ta K, U 10 m wind m/s), minimum 50. CLM5 (van Kampenhout 2017, Eqs. 8.21a-c) alternative: `rho_T = 50 + 1.7*(Ta - Tf + 15)^1.5` for -15 < Ta-Tf <= +2 C, `rho_T = -3.833*dT - 0.0333*dT^2` for dT <= -15 C, `rho_w = 266.861*((1 + tanh(U/5))/2)^8.8`; rho = rho_T + rho_w. The Hedstrom & Pomeroy (1998) relation recalled earlier remains UNVERIFIED (not used).
- Constants: rho_max = 300 (cold) / 500 (melting) kg/m3 and tau = 200 h are FSM2 defaults (VERIFIED). Note that tau_ref temperature dependence `a` in the proposal is our own addition and is **[heuristic — tune]**; FSM2 uses a single tau. Observational check: settling of a 20 cm storm to 14-16 cm in 24-36 h is typical for cold snow (field experience; flag [heuristic]).
- Output "skiable powder depth" = sum over cohorts of d_k for cohorts whose class is powder-like (see 5.3), minus bury of crust layers; plus weight of supporting layer (see section 3: ski penetration).

### 2.2 Shortwave on a tilted slope

**Solar geometry** (textbook; Iqbal 1983 "An Introduction to Solar Radiation", Academic Press [recalled]; Duffie & Beckman "Solar Engineering of Thermal Processes" [recalled]):

```
cos z = sin(lat) sin(dec) + cos(lat) cos(dec) cos(h)           # h = hour angle (rad), dec = solar declination
dec ~ 23.45 deg * sin(2*pi*(284 + n)/365)                       # Cooper (1969) approximation; n = day of year (accuracy ~ 1-2 deg; prefer the NOAA/Spencer Fourier series in the Verification addendum)
cos i = cos z cos b + sin z sin b cos(phi_s - gamma)            # incidence angle on slope
```

Direct on slope (W/m2): `SW_dir_slope = max(0, DNI * cos i)` — use DNI from NWP if available (e.g. Open-Meteo `direct_normal_irradiance`), otherwise `SW_dir_horiz / cos z`. Diffuse (isotropic, Liu & Jordan 1963 [recalled]): `SW_dif_slope = SW_dif * (1 + cos b)/2`. Reflected from surroundings: `rho_g * G * (1 - cos b)/2`, rho_g ~ snow albedo (nearby ground). Net absorbed: `SW_abs = (1 - alpha) * (SW_dir_slope + SW_dif_slope + SW_refl)`.

Notes:
- Open-Meteo-style variables (shortwave_radiation = global horizontal, direct_radiation, diffuse_radiation, direct_normal_irradiance) are what the project plans to use [project spec]. No constants beyond the standard geometry.
- Avoid dividing by cos z at low sun (cap DNI*cos i or use direct_radiation / max(cos z, 0.05) — heuristic cap).
- Terrain shading: compute horizon elevation angle per azimuth from a DEM (e.g. 10-30 m); set SW_dir_slope = 0 if solar elevation < horizon angle in sun's azimuth. A cheaper v1: flat-horizon assumption, plus a "topographic shade" flag for north-facing steep couloirs [heuristic].
- Cloud effect is implicitly in NWP radiation fields; no extra modelling.
- Latitude/date effect: late-season March sun on S slopes can exceed 600-700 W/m2 on clear days at 46 N [heuristic order-of-magnitude]; December is far less — use NWP, not guesses.

### 2.3 Albedo

Fresh snow albedo ~0.8-0.9, aged/dirty ~0.5-0.7, melting <0.6 (US Army Corps of Engineers 1956 "Snow hydrology" [recalled]; many later papers). Common decay forms:
- Douville et al. (1995) / ISBA: linear decay in cold snow, exponential in melting snow, refresh by snowfall (mass-based) [recalled].
- FSM albedo option **VERIFIED 2026-11-30** (Essery 2015 Eq. 10 and FSM2 `src/SWRAD.F90` lines 74-83, `ALBEDO 2`): `d alpha/dt = (alpha_min - alpha)/tau_alpha + (alpha_max - alpha)*S_f/S_alpha`; tau_alpha = tau_cold = 1000 h for T_s < 0 C, tau_melt = 100 h for T_s >= 0 C; alpha_min = 0.5; S_alpha = 10 kg/m2 (S_f = snowfall rate, kg m-2 s-1); alpha_max = **0.8 in the GMD paper Table 2 but 0.85 in the FSM2 code defaults (`asmx`, `FSM2_PARAMS.F90`)** — both recorded; clamp alpha to [alpha_min, alpha_max]. Closed-form step: `alpha_lim = (alpha_min/tau + alpha_max*Sf/Sa)/(1/tau + Sf/Sa)`; `alpha += (alpha_lim - alpha)*(1 - exp(-(1/tau + Sf/Sa)*dt))`.
- Simple v1: alpha = 0.85 for cohort age < 24 h, decay linearly to 0.65 by day ~7 if dry, to 0.55 if melting; reset toward 0.85 when snowfall > 5 mm w.e. [heuristic].
- "Dust-on-crust" class: use `days since last significant (> 5 cm) snowfall` and a dust-event flag (external, optional). Without dust forecasts, class stays a heuristic [heuristic].

### 2.4 Longwave, cloud effects

- Clear, dry, calm night: net longwave loss can cool the surface several K below T_a (radiative cooling) — surface hoar and near-surface faceting conditions (section 2.7).
- Cloudy, warm nights: downwelling longwave ~ close to blackbody at T_a, little cooling; no refreeze if T_a > 0.
- Downwelling clear-sky longwave: epsilon_clr = f(e, T_a) e.g. Brutsaert (1975) `epsilon = 1.24 (e / T_a)^(1/7)` (e in hPa, T_a in K) [unverified — recalled; check units and the coefficient 1.24]; cloud correction Konzelmann et al. (1994) for Greenland, or `L_dn = L_clr (1 - c^k) + c^k sigma T_cloud^4` [recalled, form only].
- Net longwave at surface: `L_net = epsilon_s (L_dn - sigma T_s^4)`, sigma = 5.670e-8 W m-2 K-4, epsilon_s ~ 0.98-0.99 [recalled]. Units W/m2.
- If the NWP supplies downwelling longwave, use it directly; else the cloud-cover based proxy.

### 2.5 Surface temperature estimate and "does the surface reach 0 C?"

**Raleigh, M.S., Landry, C.C., Hayashi, M., Quinton, W.L., Lundquist, J.D. (2013) "Approximating snow surface temperature from standard temperature and humidity data: New possibilities for snow model and remote sensing evaluation", Water Resources Research 49, 8053-8069, doi 10.1002/2013WR013958** — abstract VERIFIED 2026-11-30 (via OpenAlex metadata; Wiley full text returned 403, so the body/RMSE tables were not read). Abstract findings: hourly data from seven sites; T_d approximated T_s with the lowest overall bias, ranging from -2.3 to +2.6 C across sites and from -2.8 to 1.5 C across the diurnal cycle; T_a (used in prior studies) was the least robust predictor at all sites; T_d approximation most reliable at night, at sites with infrequent clear-sky conditions, and at windier sites (frequent turbulent instability). Hence it is least reliable on clear, calm, sunny days (our sun-crust case). The `min(0, .)` cap below is our own addition, not from the paper. Use as first guess:

```
T_s0 = min(0, T_d)                                   # Raleigh et al. 2013 [recalled]
```

**Heuristic corrections** [heuristic — tune]:

```
dT_rad = -k_rad * (1 - cloud) * f(u)              # clear-sky radiative cooling, strongest when calm; f(u) = 1/(1+u/u0)
dT_sw  = +k_sw  * SW_abs / (1 + u/u1)             # daytime heating from absorbed shortwave
T_s = min(0, T_s0 + dT_rad + dT_sw)               # capped at melting point
```

Constants k_rad (K), k_sw (K per W/m2), u0, u1 are **unconfirmed — fit to observations** (e.g. IR surface temperature from resort/SLF stations, or against FSM2 output).

**Bulk energy-balance alternative** (physical, still light):

```
0 = SW_abs + L_net + H + LE + G + M_term                [W/m2]
H  = rho_air c_p C_H u (T_a - T_s)                      (c_p = 1005 J kg-1 K-1)
LE = rho_air L_s C_E u (q_a - q_sat(T_s))               (L_s ~ 2.83e6 J/kg sublimation)
```

C_H, C_E (bulk transfer coefficients, stability-dependent; order 1e-3) are **unconfirmed** here; defined in FSM2 `SFEXCH` and Essery's papers [recalled]. Melt potential if T_s would exceed 0 C:

```
melt rate (mm w.e./h) = (sum of surface fluxes at T_s=0, W/m2) * 3600 / (rho_w L_f)     L_f = 3.34e5 J/kg
```

Rule of thumb: 1 MJ/m2 melts ~3 mm w.e. (physical: 1e6 / 3.34e5 = 3.0). At 500 W/m2 incoming shortwave and alpha 0.8, 100 W/m2 absorbed -> up to 1.1 mm/h if all goes to melt, much less if the surface is still below 0 and conduction takes it (warm-up phase). The "cold content" of the surface layer must be removed first: `cold_content = rho c_ice d_active |T_layer|`, c_ice ~ 2100 J kg-1 K-1; d_active ~ the top 2-5 cm [heuristic].

### 2.6 Degree-hour / temperature-index methods

- Hock, R. (2003) "Temperature index melt modelling in mountain areas", Journal of Hydrology 282, 104-115, doi 10.1016/S0022-1694(03)00257-9 [bibliographic data VERIFIED via Crossref 2026-11-30; paper body/table not read]. Form: `M = DDF * max(T_a - T_t, 0)` (mm w.e. per day per K). DDF range: a 2026 HESS paper (hess-30-2613-2026, Introduction) states that snow melt factors in the literature range 0.5-20 mm (C d)-1 with typical values 2-6, citing Hock (2003) among others; Hock's own snow-DDF table range (18 snow sites) was not read, so "2-6, basin dependent" is VERIFIED only as a secondary statement; enhanced form with radiation, Pellicciotti et al. (2005) J. Glaciology 51(175), 573-587 [recalled]: `M = TF * T_a + SRF * (1 - alpha) * G` for T_a > T_t. TF and SRF are glacier-specific (not universal).
- For a crust/state machine we do not need melt amount — we need "melting surface happened for X hours". Use cumulative positive degree-hours since last snowfall: `PDH += max(T_band - 0, 0) * dt_hours` and `SWabs_cum += SW_abs * dt` (MJ/m2). Thresholds are heuristic (section 5.3).

### 2.7 When does a sun crust / melt-freeze crust form?

Mechanism [unverified — recalled; consistent across Fierz et al. 2009 "The International Classification for Seasonal Snow on the Ground", IHP-VII Technical Documents in Hydrology 83, UNESCO/IACS (https://unesdoc.unesco.org — check URL) and avalanche-forecasting texts (McClung & Schaerer, "The Avalanche Handbook")]:
1. Surface layer receives enough absorbed shortwave (and/or warm air + sun) that the surface reaches 0 C and liquid water appears in top few cm, **even if T_a < 0** (sun crusts occur at air temperatures well below freezing on steep sunny slopes).
2. Liquid water refreezes (night, shade, cloud, wind cooling) -> **sun crust** (thin, often < 1 cm, breakable) or **melt-freeze crust** (thicker, multiple cycles).
3. Fresh snow on top of a crust = "powder on crust" (skiable depth reduced).

**Added 2026-11-30**: the only quantitative energy-balance numbers found are from Ozeki & Akitaya (1998) "Energy balance and formation of sun crust in snow", Annals of Glaciology 26, 35-38, doi 10.3189/1998aog26-1-35-38 (abstract read via OpenAlex): cold wind-tunnel experiments reproduced sun crust (thin ice layer with cavities from internal melting beneath) with surface cooling rate of -50 to -100 W/m2 and shortwave absorption exceeding 200 W/m2; meltwater retained by capillary force refreezes in a thin layer. The companion Japanese-language paper (Seppyo 59:387, 1997) states sun crust forms on dense snow when the surface is cooled radiatively while transmitted sunlight melts the interior. These are laboratory conditions, not a forecast threshold: the 100-140 W/m2 trigger below remains HEURISTIC (and lower than the 200 W/m2 lab figure; tune upward/calibrate). No SLF/Hirashima numeric threshold was found. Candidate proxies [heuristic]:
- `melting_flag = (T_s_est >= -0.5) for >= 2 h` or `SW_abs_hour >= S_crit` with S_crit ~ order 0.3-0.5 MJ/m2 per hour (~100-140 W/m2 absorbed) while T_a > -8 C [heuristic].
- Refreeze flag = after melting, `T_s_est < -2 C` for ≥ 3 h (clear-sky night or T_a < -3 C).
- Crust thickness proxy = melted mm w.e. (melt energy / L_f) refrozen; "thin" if < ~1 mm w.e., "thick" if > ~3 mm w.e. [heuristic].

**Rain-on-snow crust**: rain (T_w above threshold) onto snow, then T_a drops below 0 for hours -> rain crust; rain amount thresholds heuristic. Related: wet-snow metamorphism (Colbeck, S.C. 1982 "An overview of seasonal snow metamorphism", Reviews of Geophysics 20(1), 45-61 [recalled]) for liquid-water-driven growth and melt-freeze.

**Rime/freezing-fog crust**: formed when supercooled droplets freeze on contact, cloud base at slope elevation, T_a < 0 and RH ~100 %, moderate wind [recalled generally]. Cloud-base/in-cloud detection from NWP RH at pressure levels or low-cloud cover; mark as "rimed surface" [heuristic].

**Sublimation** [recalled]: loss rate scales with (q_sat(T_s) - q_a) * u; during dry windy cold conditions removes ~ tenths of mm w.e./day; matters for preservation outlook over weeks, minor over days. Can use bulk LE equation above; otherwise ignore in v1.

### 2.8 Wind transport

- **Li, L. and Pomeroy, J.W. (1997) "Estimates of threshold wind speeds for snow transport using meteorological data", Journal of Applied Meteorology 36(3), 205-213** [abstract VERIFIED 2026-11-30 (OpenAlex): 16 prairie stations, six winters; threshold 10 m wind 4-11 m/s, mean 7.7 m/s, dry snow; 7-14 m/s, mean 9.9 m/s, wet snow; nonlinear but generally positive correlation with air temperature; empirical model for dry snow only. The paper body is paywalled and was not read; the fresh-vs-aged split is NOT in the abstract.] Equation VERIFIED 2026-11-30 as reproduced (attributed to Déry & Yau 1999 / Li & Pomeroy 1997) in Gadde & van de Berg (2024), The Cryosphere 18, 4933-4953, Sect. 2: `u_thr = 9.43 + 0.18*T_2m + 0.0033*T_2m^2`, T_2m in C, u_thr at 10 m in m/s. Minimum at about -27 C (~7.0 m/s), 9.43 at 0 C, consistent with Pomeroy & Brun (7 m/s near -25 C, 9.4 near 0 C). Recalled form (now confirmed):

```
u_t(10 m) = A + B * T_a + C * T_a^2        [m/s; T_a in C, roughly -35..0]
```
with A = 9.43, B = 0.18, C = 0.0033 (m/s, m/s/K, m/s/K^2); mean 7.7 m/s for dry snow, 9.9 m/s for wet snow. Constants confirmed from a secondary reproduction only (primary paper not read). Note the 10 m wind they use is at a standard height over open terrain; NWP 10 m wind is a grid-cell mean that typically underestimates ridge-top wind [recalled/heuristic].
- **Typical thresholds**: ~4-6 m/s for fresh loose snow at the surface, ~7-11 m/s for settled/older snow [heuristic range from the task brief; consistent with Li & Pomeroy]. Avalanche-literature texts (Schweizer, Jamieson, Schneebeli 2003 "Snow avalanche formation", Reviews of Geophysics 41(4), 1016 [recalled]) give similar order.
- **Drifting-snow indices**: Météo-France Sytron/Crocus drift scheme — Guyomarc'h, G. and Merindol, L. (1998) "Validation of an application for forecasting blowing snow", Annals of Glaciology 26, 138-143 [recalled]; Durand et al. (2001) "Snow drift in the French Alps / Crocus" [recalled — uncertain]. Transport rate proportional to (u - u_t)^n above threshold [recalled; n and coefficient unconfirmed]. **VERIFIED 2026-11-30** (Vionnet et al. 2012 Eqs. 10-12; CLM5 tech note Eq. 8.50c): driftability `S_I = -2.868*exp(-0.085*U) + 1 + M_O` (U 10 m wind m/s; S_I > 0 means drifting, S_I = 0 is the threshold wind), mobility index `M_O = 0.34*(0.75*d - 0.5*s + 0.5) + 0.66*F(rho)` (dendritic) or `0.34*(-0.583*gs - 0.833*s + 0.833) + 0.66*F(rho)` (non-dendritic), `F(rho) = 1.25 - 0.0042*(max(50, rho) - 50)`. Worked example (our arithmetic, rho = 100 kg/m3, F = 1.04): fresh dendritic snow (d=1, s=0) gives M_O = 1.11 and threshold S_I = 0 at U = 3.6 m/s; the CLM5 simplification `M_O = -0.069 + 0.66*F(rho)` (grain-independent) gives M_O = 0.62 and U = 6.7 m/s. Treat as indicative; Crocus needs grain state (d, s) we do not track. Crocus drift compaction: tau = 48 h, rho_max = 350 kg/m3. Original Guyomarc'h & Merindol (1998) not read. Use a simple index: `I_drift = sum over hours of max(u_ridge - u_t, 0)^2` (dimensionless count) [heuristic].
- **Spatial redistribution / lee-loading**: Winstral, A., Elder, K., Davis, R.E. (2002) "Spatial snow modeling of wind-redistributed snow using terrain-based parameters", J. Hydrometeorology 3, 524-538 [recalled]: Sx = maximum upwind slope index along wind direction within a search distance. Positive Sx (sheltered, lee) = deposition; negative = scour. Lehning & Fierz (2008) "Assessment of snow transport in avalanche terrain", Cold Regions Science and Technology 51, 240-252 [recalled]. Vionnet et al. (2014) "Simulation of wind-induced snow transport and sublimation in alpine terrain using a fully coupled snowpack/atmosphere model", The Cryosphere 8, 395-415 [recalled].
- **Our v1 aspect rule** [heuristic]: for wind direction phi_w (from), aspect gamma:
  - `delta = angle between gamma and phi_w + 180` (lee side faces away from wind: gamma ~ phi_w + 180 means lee).
  - `lee_factor = cos(gamma - (phi_w + 180))` clipped [-1,1]; positive -> loading, negative -> scouring.
  - Wind-slab flag if lee_factor > 0.5 and `I_drift` above threshold and new snow present; "wind-scoured / hardpack" if lee_factor < -0.5.
  - Exposure scaling: `u_ridge = u_nwp10 * f_exp(band, terrain)`, f_exp from 1.0 (valley) to ~1.5-2.0 (exposed ridge) [heuristic]; top band more exposed than base.
  - Redistributed fraction: unknown from literature in simple form; use `0.1-0.3 * snow transported` as tunable [heuristic].
- **Wind-slab / wind-crust formation**: wind-transported snow fragments and sinters into denser cohesive slab (density 250-400 kg/m3 [recalled order]); at low temperature, slab forms less quickly; wind crust on windward faces from sintering/erosion (hard, thin).

### 2.9 Near-surface faceting and surface hoar ("recycled powder")

- **Surface hoar**: grows by deposition on surface cooled below air dew point on clear, calm nights with high humidity. **CORRECTED 2026-11-30**: Horton, S., Schirmer, M., Jamieson, B. (2015) "Meteorological, elevation, and slope effects on surface hoar formation", The Cryosphere 9, 1523-1546, doi 10.5194/tc-9-1523-2015 (was "1593?"): modelled growth associated with warm air temperatures, high humidity, cold surface temperatures and low wind speeds (abstract read; no numeric thresholds in the abstract); SNOWPACK virtual slopes systematically predicted smaller hoar on south aspects, while field observations showed a complex mix of surface hoar and sun crust. Horton, S., Bellaire, S., Jamieson, B. (2014) "Modelling the formation of surface hoar layers and tracking post-burial changes for avalanche forecasting", Cold Regions Science and Technology 97, 81-89, doi 10.1016/j.coldregions.2013.06.012 (abstract read): surface hoar crystal size linearly related to modelled vapour mass flux (latent heat flux), r2 = 0.84 (weather-station data) / 0.70 (GEM15 NWP data); crystal-size RMSE 2.4 / 4.1 mm; buried layers keep high propagation propensity up to six weeks. The "Horton & Jamieson 2016" item recalled earlier could not be identified (the related work is Horton's 2015 thesis, doi 10.11575/prism/26956) — dropped. No wind/RH numeric thresholds were verified: the `u < 3 m/s`, `RH > 80 %` test below stays HEURISTIC; a physically sourced alternative is the Horton 2014 vapour-flux approach (needs latent-heat flux, coefficients not read). Core indices from these: clear sky, wind < ~2-3 m/s [recalled], RH high (> ~70-90 %), T_s < T_dew (surface below dew point) [recalled]; our v1 test `(1 - cloud) > 0.7`, `u < 3 m/s`, `RH > 80 %`, `T_a < 0` for >= 6 h [heuristic from those physics].
- **Near-surface faceting**: **CORRECTED 2026-11-30**: Birkeland, K.W. (1998) "Terminology and Predominant Processes Associated with the Formation of Weak Layers of Near-Surface Faceted Crystals in the Mountain Snowpack", Arctic and Alpine Research 30(2), 193-199, doi 10.2307/1552134 (it is a journal paper, not an ISSW proceedings paper); abstract read: proposes terminology and three predominant processes giving extreme near-surface temperature gradients: radiation recrystallisation, melt-layer recrystallisation, diurnal recrystallisation. No numeric gradient threshold in the abstract. Juneau observations (Alaska, Arctic Antarctic Alpine Res. 37, 2005, doi 10.1657/1523-0430(2005)037[0316:nfcfas]2.0.co;2, abstract read) report faceted crystals 1-2 mm forming with gradients above 70 C/m in the upper 25 cm and vapour-pressure gradients above 5 mb/m for up to 48 h; the "> ~10 K/m" figure below is the classic textbook threshold and remains UNVERIFIED here. Sub-processes: (i) diurnal recrystallisation, (ii) radiation recrystallisation, (iii) melt-layer recrystallisation. Driver: strong temperature gradient near surface (> ~10 K/m, classic threshold for faceting from Colbeck/McClung [recalled]) over a thin layer — so the top 5-10 cm of thin new snow over cold clear nights turns to facets within a day or two; thick snow with warm layer less so.
- **For powder skiing**: faceted surface layers produce "sugary" / "recycled powder" feel (skiable but poorer, less supportive) and are a persistent weak layer for avalanche forecasting once buried. For v1: `facet_hours += dt` while (T_a_below_threshold, clear, calm, thin snow); then class "faceted surface / sugary" if facet_hours > ~24 [heuristic].

### 2.10 Rain-snow line, wet-bulb, band temperatures, inversions

- **Wet-bulb**: `T_w` from T_a, RH, pressure by Stull (2011) approximation [recalled]: `T_w = T atan[0.151977 (RH + 8.313659)^0.5] + atan(T + RH) - atan(RH - 1.676331) + 0.00391838 RH^1.5 atan(0.023101 RH) - 4.686035` (T in C, RH in %). Stull, R. (2011) "Wet-bulb temperature from relative humidity and air temperature", J. Applied Meteorology and Climatology 50, 2267-2269 [recalled; verify coefficients — I am fairly but not fully certain; do not hard-code without checking]. Alternative: iterative psychrometric.
- **Rain-snow partition**: Jennings, K.S. et al. (2018) "Spatial variation of the rain-snow temperature threshold across the Northern Hemisphere", Nature Communications 9, 1148 [recalled]: median T_a threshold ~1.0 C; strong dependence on humidity/elevation. Wang, Y.-H. et al. (2019) "A wet-bulb temperature-based rain-snow partitioning scheme improves snowpack prediction over the drier western US", Geophysical Research Letters 46 [recalled]. Practical: use `T_w` threshold ~ 0 to 1.5 C with a mixed-phase ramp (e.g. snow fraction linearly from 1 at T_w=0 C... to 0 at T_w=2 C) [heuristic, tune]. Freezing level from NWP also gives a check.
- **Lapse-rate downscaling**: fixed environmental lapse ~ 6.5 K/km (ICAO standard atmosphere) is crude; actual surface lapse varies 3-9 K/km seasonally/diurnally (Minder, J.R., Mote, P.W., Lundquist, J.D. 2010 "Surface temperature lapse rates over complex terrain: Lessons from the Cascade Mountains", JGR 115, D14122 [recalled]). **Better**: interpolate T from NWP pressure-level data (e.g. 1000/925/850/700 hPa) to the geopotential height of each band: `T(z) = interp_z(T_level, Z_level)`; this follows inversions automatically. Caveats: levels below surface are extrapolated in NWP (use only levels above model terrain); coarse vertical spacing smears thin inversions; at the grid-cell surface use the NWP 2 m temperature with its model-elevation offset.
- **Inversions**: cold-air pools in valleys; rain at base and snow at top; mid-slope warm belt. Using pressure-level interpolation + 2 m temperature blended near the surface handles it. Flag "inversion" when T at 850 hPa > T at 1000/925 hPa levels above ground; report to user (cold valley / warm top; sun crust unlikely at base but likely mid, etc.).
- **Temperature at aspect**: air temperature is aspect-independent in the model; the aspect effect is in absorbed shortwave and (via wind) transport.

---------------------------------------------------------------------

## 3. Existing "surface condition" or "ski quality" indices

All entries below are [unverified — recalled] unless stated; I did not verify any bulletin or index document today.

- **SNOWPACK ski penetration depth**: stability index in the SNOWPACK output (Lehning, Bartelt, Brown, Fierz 2002, CRST 35, 169-184; Jamieson, J.B. and Johnston, C.D. (1998) "Refinements to the stability index for skier-triggered dry-slab avalanches", Annals of Glaciology 26, 296-302 [recalled]). Form: `Pskier = (F_skier-derived load vs layer hardness)`, i.e. depth where the skier's load is supported by a layer; used for avalanche stability but **directly relevant to "how deep do skis sink"**. Layer hardness is from density and grain type; a fresh powder layer has low hardness -> large penetration. We can borrow the concept with a simple hardness(rho) table (Fierz et al. 2009 hand hardness scale; Geldsetzer & Jamieson 2000 "Estimating dry snow density from grain form and hand hardness", ISSW 2000 [recalled]).
- **Avalanche bulletins**: Swiss (SLF) and Austrian (LAWIS/regional services) bulletins describe the snow surface in prose (e.g. "Triebschnee" for wind-drifted, "Schmelzharschdeckel" for melt-freeze crust, "Neuschnee", "Oberflaeche" with sun-crust remarks) [recalled; verify with current bulletin text]. Météo-France's BRA ("Bulletin d'estimation du risque d'avalanche") includes "qualité de la neige" remarks (poudreuse, croûte de regel, neige humide/lourde) [recalled]. Norway: Varsom avalanche problems classes (wind slab, persistent weak layer, wet snow, new snow ("nysnoe"), glide snow) — surface description is secondary [recalled]. Avalanche Canada uses avalanche problems and the Mountain Information Network (MIN) reports with free-text "snow surface"/"ski quality" style fields [recalled]; MIN is user-submitted, typically CC-licensed? — [unverified]. 
- **Skitourenguru**: route-risk assessment from avalanche bulletin + terrain (Schmudlach, G., Winkler, K., Köhler, J. 2018 "Quantifying the effect of terrain and avalanche forecast..."? exact title unverified [recalled]) — it is about avalanche risk, not surface quality. Ignore as a quality index; may be a model for transparent terrain+forecast fusion.
- **Surface-class terms in the literature**: Fierz et al. (2009) International Classification for Seasonal Snow on the Ground: grain shapes PP (precipitation particles), DF (decomposing/fragmented), RG (rounded grains), FC (faceted crystals), DH (depth hoar), SH (surface hoar), MF (melt forms), IF (ice formations) with crust subtypes (IFrc rain crust, IFsc sun crust, IFbc, IFic) [recalled; confirm 'IFsc' etc. from the UNESCO PDF]. These are the right "scientific" vocabulary for our internal flags.
- **Studies predicting surface conditions from model output**: Horton and co-workers (surface hoar and faceting modelling with NWP-driven SNOWPACK, section 2.9), Haegeli et al. (e.g. Horton, Haegeli, ... 2020 "A snowpack-model-based avalanche forecasting aid") [recalled; titles uncertain]. I did not find (in my recall) a validated "powder quality index" in the peer-reviewed literature. Commercial "powder score"/snow-quality products (e.g. OpenSnow, Snow-Forecast) are proprietary and unvalidated. **Gap = our opportunity**, and a reason to publish our rules and thresholds openly and to track validation honestly.
- **Validation**: SNOWPACK/Crocus validation is usually against snow height, SWE, density profiles, grain type from stability tests (e.g. Lehning et al. 2002 Part III; Vionnet et al. 2012 VERIFIED to include Col de Porte comparison). Surface-class validation (is the top cm a crust?) is rarer.

---------------------------------------------------------------------

## 4. Open observational data for later validation

All items [unverified — recalled; the endpoints I tried today either 404'd or returned only a Swagger shell]. Check terms before use.

| Source | What | Access/key | Notes |
|---|---|---|---|
| regObs (Norway, NVE/Varsom) | Crowd-sourced observations including snow surface, snow profile, avalanche, danger sign | Open REST API (`api.regobs.no`), no key for public GET [recalled; the Swagger page loaded only as an empty shell today, endpoints not read] | Good surface observations (surface type, wetness). Norwegian terms. Licence: Norwegian NLOD [recalled] |
| LAWIS (Austria) | Snow profiles, stability tests, avalanche events, weather | Public API, no key [recalled; documentation URL tried returned 404] | Profile data include top layer grain type |
| SnowPilot.org | North American snow profiles (XML) | Public downloads; the site returned HTTP 403 to my fetch today | Terms to check; `snowpylot` parses format |
| data-avalanche.org (SLF / Swiss) | Avalanche data / profiles (SLF open data) | Open data portal [recalled] | Profiles around Switzerland |
| SLF IMIS / WSL stations (Switzerland) | Automated station snow height, temperature, IR surface temperature at many sites | Open data via SLF/ OpenData Swiss [recalled; check] | Useful for T_s estimate validation (IR temp) |
| Resort snow reports (text/web) | "Powder", "packed powder", "corn" | Scrape-risky; ToS; manual labelling | Direct ski-class labels; noisy |
| Avalanche bulletins (text) | Surface remarks | Public; ToS vary | Parse "Triebschnee", "Schmelzharsch" |
| Webcams / satellite | Snow albedo/ crust indirectly | Complex | Later |
| Own users | One-tap feedback ("was it good?") | Self-hosted | Highest-value long-term |

---------------------------------------------------------------------

## 5. Concrete proposal: per-cell bucket state machine

### 5.1 Granularity and inputs

- Cell = (resort r, band b in {base, mid, top}, aspect a in {N, E, S, W} initially; upgrade to 8 sectors later). Slope angle b_slope per cell (tunable ~30-35 deg).
- Hourly forcing (from NWP point at band elevation): T_a (downscaled via pressure levels), RH, u10 (scaled), wind direction, precip (rain/snow partition by T_w), cloud cover (low/mid/high), shortwave components, freezing level, pressure-level temps.
- State is advanced hourly from the last stored state; nightly or continuous job; for a forecast, advance the state through forecast hours, producing a time series of class/depth per cell (uncertainty from ensembles later).

### 5.2 State vector

```
cohorts: list of { mass_kgm2, rho, T_form, t_age_h, wind_affected: bool, melt_hist: bool }   # newest last; capped to N=4 cohorts
base_surface: enum {unknown, hard_crust, melt_freeze, sun_crust, firm, loose}               # what is under the cohorts
surf_type: enum (current)
liquid_flag: bool                       # surface layer holds liquid water now
crust_flag: {none, thin_sun, melt_freeze, rain}       # crust at surface of old snow, buried when new snow > 3 cm
PDH_since_snow: float (K h)             # positive degree-hours since last snowfall > threshold
SWabs_since_snow: float (MJ/m2)         # cumulative absorbed shortwave since last snowfall
n_melt_hours, n_refreeze_hours          # consecutive counters
facet_hours: float                      # accumulated clear/cold/calm hours (hoar/faceting)
drift_load: float                       # accumulated wind-transport index while new snow present
t_since_snow_h: float
rain_since_snow_mm: float
```

### 5.3 Rules and thresholds

Each hour, for each cell:

```
1. downscale T_a (pressure-level interp), compute T_w, u_ridge, wind lee_factor
2. phase: snow_frac = ramp(T_w); add snow cohort if snowfall > eps (mass, rho_new = f(T_a,u), T_form = T_a)
   if rain_frac > 0 and rain > r_crit: rain_since_snow += rain
3. SW_abs from slope geometry & albedo (alpha by cohort age)
4. T_s_est = min(0, min(T_a, T_d) + dT_rad + dT_sw)       # section 2.5
5. melting = (T_s_est >= T_melt_hi) or (T_a > 0) or (rain on snow)
   if melting: PDH += max(T_a,0); n_melt_hours += 1; n_refreeze_hours = 0; liquid_flag = True
   else: n_refreeze_hours += 1 (if liquid_flag and n_refreeze_hours >= N_rf: crust forms by prior melt type)
6. settling of cohorts (section 2.1); recompute depths
7. wind: if u_ridge > u_t(T_a): drift_load += (u_ridge - u_t)^2 * dt; mark cohorts wind_affected; slab if lee & load > L_slab
8. facets: if clear & calm & cold: facet_hours += dt else decay
9. classify (below)
10. output skiable powder depth = sum depth of cohorts with class powder-like; minus penalty (wind affected, crust underneath)
```

**Class decision (priority order)** — see also thresholds table:

1. `wet_heavy`: liquid_flag now and (T_a > 0 or rain) — "wet/heavy".
2. `rain_crust`: rain_since_snow >= R_rain and subsequent refreeze (n_refreeze_hours >= N_rf) — else `wet_heavy`.
3. `melt_freeze_crust`: previous melt event (liquid_flag) with subsequent refreeze and cumulative PDH or n_melt_hours large; `corn` if mid-day softened melt-freeze layer (T_s_est near 0 after morning crust, SW_abs moderate) — i.e. spring cycle.
4. `sun_crust`: melting at surface on sunny aspect while T_a < 0, followed by refreeze; no deep liquid.
5. `wind_slab` / `wind_affected` / `wind_scoured`: from lee_factor and drift_load.
6. `dust_on_crust` (optional): crust + t_since_snow large + dust flag (external) [heuristic, rarely applicable].
7. `settled_powder`: cohorts exist, age > ~24-48 h, density > ~150-200 kg/m3 [heuristic].
8. `cold_powder`: fresh/young cohorts, T_a < ~ -5 C, density low (<~ 120-150 kg/m3 [heuristic]), not wind-affected.
9. `recycled_powder / faceted`: facet_hours >= F_crit.
10. `hardpack`: no cohort > a few cm, t_since_snow large, no crust/wet.

### 5.4 Thresholds table (source and confidence)

"L" = literature-backed form; constant should be verified; "H" = heuristic to tune; "P" = physical constant (confident).

| Item | Value / form | Source | Confidence |
|---|---|---|---|
| Latent heat of fusion | L_f = 3.34e5 J/kg (1 MJ/m2 ~ 3 mm w.e.) | physical constant | P |
| Stefan-Boltzmann | 5.670e-8 W m-2 K-4 | physical constant | P |
| Slope incidence angle | cos i = cos z cos b + sin z sin b cos(phi_s - gamma) | Iqbal 1983; Duffie & Beckman | L (textbook) |
| Isotropic diffuse on slope | D (1 + cos b)/2 | Liu & Jordan 1963 | L (textbook) |
| Snow-surface temperature first guess | T_s ~ min(0, T_d) | Raleigh et al. 2013 [recalled] | L (verify) |
| Radiative-cooling / SW-warming corrections | k_rad, k_sw, u0, u1 | none | H — fit |
| Melting surface test | T_s_est >= -0.5 C | none | H |
| Sun crust trigger | absorbed SW >= ~100-140 W/m2 for >= 2-3 h with T_a > -8 C | none (mechanism: Fierz 2009; McClung & Schaerer) | H |
| Refreeze criterion | T_s_est < -2 C for >= 3 h | none | H |
| Rain-snow threshold | T_w ~ 0-1.5 C, ramp to 2 C | Jennings 2018; Wang 2019 (recalled) | L/H |
| Rain crust trigger | rain on snow >= ~2-5 mm then refreeze | none | H |
| New-snow density | rho_new = f(T_a) (e.g. Hedstrom & Pomeroy 1998 form) | recalled | L (verify constants) |
| Settling | Anderson (1976) exponential + overburden; or relaxation rho -> rho_max | Anderson 1976; SNTHERM | L form / H constants |
| rho_max for settled dry powder | ~250-350 kg/m3 | field knowledge | H |
| Powder-like vs settled | age < 24 h / > 48 h; rho < ~150 / > ~200 | none | H |
| Wind transport threshold (dry) | u_t = A + B T + C T^2 (A~9.4, B~0.18, C~0.0033 m/s) | Li & Pomeroy 1997 (recalled) | L (verify) |
| Practical thresholds | 4-6 m/s loose fresh, 7-11 m/s settled | Li & Pomeroy; Schweizer 2003 order | L/H |
| NWP-to-ridge wind scaling | f_exp 1.0 valley ... 1.5-2.0 ridge | none | H |
| Lee-loading | cos(gamma - (phi_w + 180)) > 0.5 -> loading | Winstral 2002 concept | L concept / H numbers |
| Wind slab density | 250-400 kg/m3 | recalled | L |
| Surface hoar growth | clear (>70 % clear), u < ~3 m/s, RH > ~80 %, T_a < 0, >= 6 h | Horton et al. | L concept / H numbers |
| Near-surface faceting | temp gradient > ~10 K/m in top layer; thin new snow, clear cold nights | Birkeland 1998; Colbeck | L concept / H numbers |
| Facet class trigger | facet_hours >= ~24 | none | H |
| Albedo | fresh 0.85, aged 0.5-0.7 | US Army Corps 1956; FSM family | L range / H decay |
| Degree-day factor | 2-6 mm/K/day (basin dependent) | Hock 2003 | L range |
| Lapse rate | use pressure-level interpolation; fallback 6.5 K/km | ICAO; Minder 2010 | L |
| Inversion flag | T(850 hPa) > T(1000/925 hPa above ground) | none | H |
| Ski penetration | SNOWPACK Pskier concept; hardness(rho) | Jamieson & Johnston 1998 | L concept |

### 5.5 Pseudo-code sketch

```python
@dataclass
class Cohort:
    mass: float
    rho: float
    t_form: float
    age_h: float
    wind: bool = False


@dataclass
class CellState:
    cohorts: list[Cohort]
    pdh: float = 0.0  # K h since last snowfall
    sw_cum: float = 0.0  # MJ/m2 absorbed since last snowfall
    n_melt: int = 0
    n_refreeze: int = 0
    liquid: bool = False
    crust: str = "none"  # none | sun | melt_freeze | rain
    facet_h: float = 0.0
    drift: float = 0.0
    rain_mm: float = 0.0
    t_since_snow_h: float = 1e9


def step(state, f, cell, params):
    # f = forcing for this hour at band elevation
    Tw = wetbulb(f.T, f.RH, f.p)
    snow, rain = partition(f.precip, Tw, params)
    if snow > params.eps_snow:
        rho_new = new_snow_density(f.T, f.u)  # Hedstrom-Pomeroy-type form; verify constants
        state.cohorts.append(Cohort(snow, rho_new, f.T, 0.0))
        bury_surface_features(state)  # crust buried if new snow > ~3 cm
        state.pdh = state.sw_cum = 0.0
        state.t_since_snow_h = 0.0
    state.rain_mm += rain
    sw_abs = (1 - albedo(state)) * slope_sw(f, cell)  # W/m2
    Ts = estimate_Ts(f, sw_abs, params)  # min(0, Tdew + corrections)
    melting = (Ts >= params.T_melt_hi) or f.T > 0 or rain > 0
    if melting:
        state.pdh += max(f.T, 0)
        state.sw_cum += sw_abs * 3600e-6
        state.n_melt += 1
        state.n_refreeze = 0
        state.liquid = True
    else:
        state.n_refreeze += 1
        if state.liquid and state.n_refreeze >= params.N_refreeze:
            state.crust = crust_type(state, f, cell, params)
            state.liquid = False
            state.n_melt = 0
    settle(state, f.T, dt=1)
    wind_update(state, f, cell, params)
    facet_update(state, f, params)
    state.t_since_snow_h += 1
    return classify(state, f, cell, params), skiable_depth(state, params)
```

### 5.6 Outputs

- `surface_class` (per hour/day), with a short "why" string built from which rule fired (transparency).
- `skiable_powder_depth_cm`: sum of powder-like cohort depths; reduced if wind-affected; capped when thin over a crust ("powder on crust, 5 cm").
- `settled_depth_cm` and `density` of newest cohort.
- `preservation_outlook`: days until the powder-like state is expected to degrade, from forecast of melting hours, wind transport hours, and rain-crust risk over the next 3-7 days (run state forward through forecast); expressed as "likely good for ~N days" with low/medium/high confidence.
- Confidence flag: increases with NWP agreement (ensemble spread later), decreases when T_a near 0 or phase marginal.

### 5.7 What to validate first (ordered)

1. **Phase and freezing level** vs observations (cheap): resort reports "rain at base", webcams.
2. **Snow-surface temperature estimate** against IR surface temperature at open stations (SLF/IMIS) — a pure physics check that tunes k_rad, k_sw.
3. **Sun crust on S aspects** vs regObs surface observations / bulletin text on clear cold days.
4. **Wind-affected vs sheltered** vs regObs "wind-affected snow" + Triebschnee mentions.
5. **New-snow settling** vs measured HN/HS at stations (e.g. 24-hour settling curves).
6. **Rain crust** after rain-on-snow events (bulletins).
7. Compare against an FSM2 run at the same forcing as a consistency check; if rules deviate strongly, fix rules or adopt FSM2.

### 5.8 Upgrade path

- Phase 2: FSM2 (MIT) vendored/compiled, run for each cell, replace settling/albedo/melt blocks; keep rule layer for classes.
- Phase 3: SNOWPACK subprocess for selected resorts; use grain types and ski penetration; keep our rules for classes for comparability.
- Ensemble / bias-correct NWP precipitation using station snow depth (SLF IMIS, SNOTEL-like where open).

---------------------------------------------------------------------

## References

VERIFIED (page read 2026-11-30):
- SLF. SNOWPACK repository. https://gitlabext.wsl.ch/snow-models/snowpack ; licence file https://gitlabext.wsl.ch/snow-models/snowpack/-/raw/master/License.txt (LGPL v3). Accessed 2026-11-30.
- Essery, R. FSM2 repository (MIT licence, Fortran). https://github.com/RichardEssery/FSM2. Accessed 2026-11-30.
- Essery, R. (2015). A factorial snowpack model (FSM 1.0). Geoscientific Model Development 8, 3867-3876. https://gmd.copernicus.org/articles/8/3867/2015/ . Accessed 2026-11-30 (abstract).
- Vionnet, V. et al. (2012). The detailed snowpack scheme Crocus and its implementation in SURFEX v7.2. GMD 5, 773-791. https://doi.org/10.5194/gmd-5-773-2012 . Accessed 2026-11-30 (abstract).

[unverified — recalled] (check before citing in user-facing material):
- Anderson, E.A. (1973). NOAA Tech. Rep. NWS 14 (Snow-17).
- Anderson, E.A. (1976). A point energy and mass balance model of a snow cover. NOAA Tech. Rep. NWS 19.
- Jordan, R. (1991). A one-dimensional temperature model for a snow cover (SNTHERM.89). CRREL Special Report 91-16.
- Bartelt, P. & Lehning, M. (2002); Lehning, M. et al. (2002), SNOWPACK Parts I-III, Cold Regions Science and Technology 35.
- Brun, E. et al. (1989, 1992) Crocus papers (J. Glaciology / Annals of Glaciology).
- Lafaysse, M. et al. (2017). ESCROC. The Cryosphere 11, 1173-1198.
- Liston, G.E. & Elder, K. (2006). SnowModel. J. Hydrometeorology 7, 1259-1276. Liston & Sturm (1998) J. Glaciology 44, 498-516.
- Endrizzi, S. et al. (2014). GEOtop 2.0. GMD 7, 2831-2857.
- Hock, R. (2003). Temperature index melt modelling in mountain areas. J. Hydrology 282, 104-115. Pellicciotti, F. et al. (2005). J. Glaciology 51, 573-587.
- Raleigh, M.S. et al. (2013). Approximating snow surface temperature from standard temperature and humidity data. Water Resources Research 49, 8053-8069 (DOI to be checked).
- Essery, R. et al. (2013). Evaluation of the ESM-SnowMIP snow models. J. Hydrometeorology.
- Li, L. & Pomeroy, J.W. (1997). Estimates of threshold wind speeds for snow transport using meteorological data. J. Applied Meteorology 36, 205-213.
- Guyomarc'h, G. & Merindol, L. (1998). Validation of an application for forecasting blowing snow. Annals of Glaciology 26, 138-143.
- Winstral, A., Elder, K., Davis, R.E. (2002). J. Hydrometeorology 3, 524-538.
- Lehning, M. & Fierz, C. (2008). Assessment of snow transport in avalanche terrain. CRST 51, 240-252.
- Vionnet, V. et al. (2014). Wind-induced snow transport and sublimation, coupled snowpack/atmosphere model. The Cryosphere 8, 395-415.
- Schweizer, J., Jamieson, J.B., Schneebeli, M. (2003). Snow avalanche formation. Reviews of Geophysics 41(4).
- Fierz, C. et al. (2009). The International Classification for Seasonal Snow on the Ground. IHP-VII Technical Documents in Hydrology 83, UNESCO.
- Birkeland, K.W. (1998). Terminology and predominant processes of near-surface faceted crystals. Proc. ISSW 1998.
- Horton, S. and co-authors (2014-2016), surface hoar and NWP-driven SNOWPACK modelling (titles to be confirmed).
- Colbeck, S.C. (1982). An overview of seasonal snow metamorphism. Reviews of Geophysics 20, 45-61.
- Jamieson, J.B. & Johnston, C.D. (1998). Refinements to the stability index for skier-triggered dry-slab avalanches. Annals of Glaciology 26, 296-302.
- Hedstrom, N.R. & Pomeroy, J.W. (1998). Hydrological Processes 12, 1611-1625.
- Stull, R. (2011). Wet-bulb temperature from relative humidity and air temperature. J. Appl. Meteorology and Climatology 50, 2267-2269.
- Jennings, K.S. et al. (2018). Nature Communications 9, 1148. Wang, Y.-H. et al. (2019). GRL 46.
- Minder, J.R., Mote, P.W., Lundquist, J.D. (2010). JGR 115, D14122.
- Iqbal, M. (1983). An Introduction to Solar Radiation. Duffie & Beckman. Liu & Jordan (1963). Brutsaert (1975). Konzelmann et al. (1994).
- McClung, D. & Schaerer, P. The Avalanche Handbook.
- Geldsetzer, T. & Jamieson, J.B. (2000). ISSW 2000.

All unverified entries must be re-checked (authors/year/DOI/page numbers/constants) before use. Access date for any URL listed: 2026-11-30.

---------------------------------------------------------------------

## Open questions

1. What exact constants does Anderson (1976) give for c1-c5, eta0, rho_d, and what does FSM2's compaction option use? (Read FSM2 `SNOWCOMP`-type routine and the FSM 1.0 paper body.)
2. Raleigh et al. 2013: exact error statistics, and does the T_d approximation hold for clear nights on slopes in alpine terrain, versus the flat-site tests?
3. Li & Pomeroy 1997: confirm A, B, C and the wet-snow factor; check how NWP 10 m wind relates to their station wind.
4. Is there any published numeric trigger for sun-crust formation as a function of absorbed shortwave and air temperature? (None found in recall.) Consider SNOWPACK/Crocus runs to derive thresholds empirically.
5. Which NWP provider variables exist for downwelling longwave and for pressure-level data at the needed vertical resolution and for how many forecast days?
6. SNOWPACK slope handling and inputs: confirm virtual-slope option, radiation partition requirements, and benchmark a one-season hindcast for runtime.
7. Licences to confirm: SURFEX/Crocus (CeCILL-C?), SnowModel, MeteoIO, GEOtop, snowpat/snowpylot, MetSim.
8. Terms of use and rate limits for regObs, LAWIS, SnowPilot, data-avalanche.org; do they allow bulk download and redistribution of derived labels?
9. How to represent uncertainty: single deterministic state vs. perturbed parameter ensemble (ESCROC-like) vs. multi-NWP ensemble.
10. Terrain shading: acceptable DEM resolution and whether per-resort horizon angles are worth precomputing.
11. How should "skiable powder depth" account for snow-base firmness and rock/cover (HS thresholds), and for steepness/wind-slab hazard? (Avalanche safety is out of scope but must be disclaimed.)

---------------------------------------------------------------------

## Verification addendum (2026-11-30)

Method: open-access PDFs and raw source files were fetched and read as text on 2026-11-30 (Essery 2015 GMD PDF; Vionnet 2012 GMD PDF; FSM2 GitHub raw source and docs; CTSM GitHub raw tech-note source; pvlib raw source; NOAA solar equations PDF; Gadde & van de Berg 2024 TC PDF). Paywalled papers were checked at abstract level only through Crossref/OpenAlex metadata. Status key: VERIFIED / CORRECTED (old -> new) / STILL UNVERIFIED / HEURISTIC (no literature value; to tune). "Secondary" = constants confirmed only through a later paper or model that reproduces them.

Notation: T in C unless stated; Tm = 273.15 K; rho in kg/m3; U = 10 m wind (m/s).

| Process | Equation with constants and units | Source actually read | Status |
|---|---|---|---|
| Settling, simplest (RECOMMENDED) | `drho/dt = (rho_max - rho)/tau_rho`; tau_rho = 200 h; rho_max = 300 kg/m3 if layer T < Tm (cold), 500 kg/m3 if T >= Tm (melting); fresh snow rho_f = 100 kg/m3; depth = mass/rho. Discrete: `rho += (rho_max - rho)*(1 - exp(-dt/tau))` | Essery 2015, GMD 8:3867, Eq. 19 + Table 2 (https://gmd.copernicus.org/articles/8/3867/2015/gmd-8-3867-2015.pdf); FSM2 `src/SNOW.F90` lines 229-240, defaults `src/FSM2_PARAMS.F90` lines 103-114 (rcld=300, rmlt=500, rhof=100, trho=200*3600 s) | VERIFIED (paper and code agree) |
| Settling, Anderson-type (FSM2 DENSTY 2) | `d rho = rho*{ g*m/eta + c1*exp[(T-Tm)/23.8 - max((rho-150)/21.7, 0)] } dt`, `eta = eta0*exp[-(T-Tm)/12.4 + rho/55.6]`; c1 = 2.8e-6 s-1; eta0 = 3.7e7 Pa s; m = snow mass above layer midpoint (kg/m2), g = 9.81 | FSM2 `docs/FSMsci.tex` (Compaction by overburden and thermal metamorphism); `src/SNOW.F90` lines 242-254; `FSM2_PARAMS.F90` line 99 (eta0), line 110 (snda) | VERIFIED. Needs layer stack; not recommended for v1 |
| Settling, Anderson as in CLM5 | Metamorphism: `CR1 = -c3*c1*c2*exp(-c4*(Tf - T))` (s-1), c3 = 2.777e-6 s-1, c4 = 0.04 K-1; c1 = 1 for rho <= 175, else exp(-0.046*(rho-175)); c2 = 2 if liquid/volume > 0.01 else 1. Overburden: `CR2 = -P_s/eta`, P_s in kg/m2 (load above + half own), `eta = f1*f2*eta0*(rho/c_eta)*exp(a_eta*(Tf-T) + b_eta*rho)`, eta0 = 7.62237e6, a_eta = 0.1 K-1, b_eta = 0.023 m3/kg, c_eta = 450 kg/m3, f1 = 1/(1+60*w_liq/(rho_liq*dz)), f2 = 4. Thickness update `dz_new = dz*(1 + CR*dt)` | CTSM docs source `doc/source/tech_note/Snow_Hydrology/CLM50_Tech_Note_Snow_Hydrology.rst` (https://raw.githubusercontent.com/ESCOMP/CTSM/master/doc/source/tech_note/Snow_Hydrology/CLM50_Tech_Note_Snow_Hydrology.rst), labels 8.41-8.46 (rendered-HTML equation numbers not checked: the escomp.github.io pages returned 404). Cites Anderson (1976), van Kampenhout et al. (2017) | VERIFIED as implemented in CLM5. Original Anderson (1976) NOT read. CORRECTED (old -> new): the note's recalled c1~2.8e-6, c2~0.04, rho_d~150, c3~0.046, eta0~3.6e6, c4~0.08, c5~0.021 -> c3 = 2.777e-6, c4 = 0.04, threshold 175 (CLM5; was 100 earlier per CTSM source comment), 0.046, eta0 = 7.62237e6 (CLM5/Crocus), a_eta = 0.1, b_eta = 0.023. Note: eta0 and c_eta differ between CLM5 (c_eta 450) and Crocus (250); FSM2's version differs again |
| Settling, Crocus viscosity | `(1/D)dD/dt = -sigma/eta`; `sigma_i = g*cos(slope)*sum(rho*D above)` (top layer half own weight); `eta = f1*f2*eta0*(rho/c_eta)*exp(a_eta*(Tfus-T) + b_eta*rho)`; eta0 = 7.62237e6 kg s-1 m-1, a_eta = 0.1 K-1, b_eta = 0.023 m3 kg-1, c_eta = 250 kg m-3; f1 = 1/(1+60*W_liq/(rho_w*D)); f2 = min(4, exp(min(g1, gs-g2)/g3)), g1=0.4, g2=0.2, g3=0.1 mm | Vionnet et al. 2012, GMD 5:773, Eqs. 5-9 (https://gmd.copernicus.org/articles/5/773/2012/gmd-5-773-2012.pdf) | VERIFIED. Too complex for v1 (needs grain size) |
| New-snow density | Crocus: `rho_new = 109 + 6*(Ta - Tfus) + 26*sqrt(U)` kg/m3 (Ta in K difference, U m/s), min 50. CLM5: `rho_T = 50 + 1.7*(Ta - Tf + 15)^1.5` for -15 < Ta-Tf <= +2 C (constant 50+1.7*17^1.5 above +2 C), `rho_T = -3.833*dT - 0.0333*dT^2` for dT <= -15 C; wind `rho_w = 266.861*((1+tanh(U/5))/2)^8.8` for U > 0.1 | Vionnet 2012 Eq. 1 (a_rho=109, b_rho=6, c_rho=26 kg m-7/2 s-1/2); CLM5 tech-note source Eqs. 8.21a-c | VERIFIED (both). Hedstrom & Pomeroy (1998) form recalled earlier: STILL UNVERIFIED (unused) |
| Albedo ageing (RECOMMENDED) | `d alpha/dt = (alpha_min - alpha)/tau_alpha + (alpha_max - alpha)*S_f/S_alpha`; alpha_min = 0.5; alpha_max = 0.8 (paper) or 0.85 (FSM2 code default); tau_alpha = tau_cold = 1000 h if T_s < 0 C, tau_melt = 100 h if T_s >= 0 C; S_alpha = 10 kg/m2; S_f snowfall rate kg m-2 s-1. Step: `alpha_lim = (alpha_min/tau + alpha_max*S_f/S_alpha)/(1/tau + S_f/S_alpha)`, `alpha += (alpha_lim - alpha)*(1 - exp(-(1/tau + S_f/S_alpha)*dt))`, clamp to [alpha_min, alpha_max] | Essery 2015 Eq. 10 + Table 2; FSM2 `src/SWRAD.F90` lines 74-83; `FSM2_PARAMS.F90` lines 97-98, 109, 112-113; `docs/FSMsci.tex` Prognostic snow albedo | VERIFIED. Two sources disagree on alpha_max (0.80 paper Table 2 vs 0.85 code and FSMsci.tex table); T_alpha (diagnostic option) is listed as 2 C in the paper and -2 C in the code. Both recorded; pick 0.85 for fresh powder and document |
| Albedo, diagnostic option | `alpha = alpha_min + (alpha_max - alpha_min)*(Tm - Ts)/T_alpha` for Ts > Tm - T_alpha (clamped), T_alpha = 2 C | Essery 2015 Sect. 2.3.1 (Eq. 11 region); FSM2 `SWRAD.F90` line 73 | VERIFIED (use prognostic instead) |
| Albedo, Douville et al. (1995) / ISBA | linear decay cold, exponential melting, mass-based refresh | not read (paywalled) | STILL UNVERIFIED; superseded by the FSM scheme above |
| Snow surface temperature shortcut | `Ts ~ Td` (dew point) as best simple approximation; bias -2.3..+2.6 C across 7 sites, -2.8..+1.5 C across the diurnal cycle; Ta worst predictor; Td best at night, with infrequent clear sky, windier sites. Our `min(0, .)` cap is not from the paper | Raleigh et al. 2013, WRR 49:8053-8069, doi 10.1002/2013WR013958, abstract (OpenAlex metadata; Wiley PDF 403) | VERIFIED (abstract only). RMSE values and daytime clear-sky figures STILL UNVERIFIED. CORRECTED: title ends "...snow model and remote sensing evaluation" (task brief said "...and data assimilation") |
| Wind transport threshold | `u_t10 = 9.43 + 0.18*T + 0.0033*T^2` (m/s at 10 m, T = 2 m air temperature in C, dry snow); minimum ~7.0 m/s near -27 C, 9.43 at 0 C | Gadde & van de Berg 2024, The Cryosphere 18:4933, Sect. 2 (https://doi.org/10.5194/tc-18-4933-2024), attributing to Dery & Yau 1999 / Li & Pomeroy 1997; consistent with Pomeroy & Brun (7 m/s near -25 C, 9.4 near 0 C) | VERIFIED (secondary; Li & Pomeroy 1997 body paywalled) |
| Threshold means | dry snow: range 4-11 m/s, mean 7.7 m/s; wet snow: range 7-14 m/s, mean 9.9 m/s (16 prairie stations, six winters, visual observations) | Li & Pomeroy 1997, J. Appl. Meteorol. 36:205-213, abstract (OpenAlex) | VERIFIED. Fresh-vs-aged split NOT in abstract: STILL UNVERIFIED (Liston et al. 2007 SnowTran-3D value 4-5 m/s for fresh snow is quoted in a HESS preprint, not read) |
| Driftability index | `S_I = -2.868*exp(-0.085*U) + 1 + M_O`; S_I > 0 drifting, S_I = 0 threshold wind. `M_O = 0.34*(0.75*d - 0.5*s + 0.5) + 0.66*F(rho)` dendritic; `0.34*(-0.583*gs - 0.833*s + 0.833) + 0.66*F(rho)` non-dendritic; `F(rho) = 1.25 - 0.0042*(max(50, rho) - 50)`; d dendricity, s sphericity, gs grain size (mm). CLM5 simplification `M_O = -0.069 + 0.66*F(rho)`. Crocus drift compaction: tau = 48 h, rho_max = 350, `Gamma = max(0, S_I*exp(-z/0.1))` | Vionnet 2012 Eqs. 10-12 and Table 3; CLM5 tech-note source Eqs. 8.50-8.50c | VERIFIED (as used in Crocus). Guyomarc'h & Merindol (1998) itself not read. Operational Meteo-France scheme details beyond this: STILL UNVERIFIED |
| Slope geometry, direct | `cos i = cos(b)*cos(z) + sin(b)*sin(z)*cos(phi_s - gamma)`, clip negative to 0; b tilt, gamma surface azimuth, same convention for phi_s | pvlib `irradiance.py::aoi_projection` (lines 165-210; https://raw.githubusercontent.com/pvlib/pvlib-python/main/pvlib/irradiance.py, BSD-3) | VERIFIED |
| Slope geometry, diffuse and reflected | Isotropic: `E_d = DHI*(1 + cos b)/2` (sky view factor); ground-reflected `E_g = rho_g*GHI*(1 - cos b)/2` | pvlib `irradiance.py::isotropic` (docstring line ~658, code line 711) and `get_ground_diffuse` (line 640); pvlib cites Liu & Jordan 1963 and Duffie & Beckman | VERIFIED (formula). Liu & Jordan / D&B originals not read. Optional anisotropic upgrades exist (Hay-Davies, Perez, Klucher) in the same file |
| Solar position, cheap | `gamma = 2*pi/365*(doy - 1 + (hour-12)/24)`; `eqtime(min) = 229.18*(0.000075 + 0.001868cos g - 0.032077sin g - 0.014615cos 2g - 0.040849sin 2g)`; `decl = 0.006918 - 0.399912cos g + 0.070257sin g - 0.006758cos 2g + 0.000907sin 2g - 0.002697cos 3g + 0.00148sin 3g` (rad); `tst = hr*60 + mn + sc/60 + eqtime + 4*lon - 60*tz`; `ha = tst/4 - 180` (deg); `cos(zenith) = sin(lat)sin(decl) + cos(lat)cos(decl)cos(ha)`; azimuth from `cos(180 - theta) = -(sin(lat)cos(zenith) - sin(decl))/(cos(lat)sin(zenith))`; sunrise zenith 90.833 deg | NOAA GML "General Solar Position Calculations" (https://gml.noaa.gov/grad/solcalc/solareqns.PDF); identical Spencer-1971 series in FSM2 `src/SOLARPOS.F90` and pvlib `declination_spencer71`/`equation_of_time_spencer71` | VERIFIED. Cooper (1969) declination in the note is a coarser alternative (pvlib `declination_cooper69`) |
| Melt energy | L_f = 0.334e6 J/kg => 1 MJ/m2 melts 1/0.334 = 2.99 mm w.e. (at 1000 kg/m3 water) | FSM2 `docs/FSMsci.tex` constants table (L_f = 0.334e6 J kg-1); arithmetic ours | VERIFIED |
| Degree-day factor, snow | `M = DDF*max(T - T_t, 0)`; DDF typical 2-6 mm (C d)-1 (literature 0.5-20) | HESS 30:2613 (2026) Introduction quoting Hock 2003 among others (secondary); Hock 2003 J. Hydrol. 282:104-115, doi 10.1016/S0022-1694(03)00257-9, body/Table not read | STILL UNVERIFIED against Hock's own table (secondary supports 2-6) |
| Surface hoar | Qualitative: growth with warm air, high humidity, cold surface, low wind; crystal size linear in vapour mass flux (r2 0.84 station, 0.70 GEM15; RMSE 2.4/4.1 mm). No numeric wind/RH thresholds read | Horton, Bellaire, Jamieson 2014, CRST 97:81-89, doi 10.1016/j.coldregions.2013.06.012 (abstract); Horton, Schirmer, Jamieson 2015, TC 9:1523-1546 (abstract) | Mechanism VERIFIED; thresholds (clear >70 %, u < 3 m/s, RH > 80 %, >= 6 h) HEURISTIC |
| Near-surface facets | Three processes: radiation, melt-layer, diurnal recrystallisation. Juneau case: >70 C/m in top 25 cm, vapour gradient >5 mb/m for up to 48 h gave 1-2 mm facets | Birkeland 1998, Arctic and Alpine Research 30(2):193-199, doi 10.2307/1552134 (abstract; CORRECTED: AAR journal, not ISSW); Juneau paper AAAR 37 (2005) abstract | Process list VERIFIED; the ">10 K/m" threshold STILL UNVERIFIED; facet_hours >= 24 HEURISTIC |
| Sun crust | Lab (cold wind tunnel): surface cooling -50 to -100 W/m2 with shortwave absorption > 200 W/m2 produces sun crust (thin ice layer, internal melt cavities beneath; meltwater retained by capillarity, refreezes at surface). No forecast threshold exists | Ozeki & Akitaya 1998, Ann. Glaciol. 26:35-38, doi 10.3189/1998aog26-1-35-38 (abstract); Seppyo 59:387 (1997) abstract | Conditions VERIFIED qualitatively (lab); forecast thresholds (SW_abs 100-140 W/m2 for 2-3 h, Ts >= -0.5 C) HEURISTIC; suggested starting point: absorbed SW > 200 W/m2 per Ozeki & Akitaya, tune on observations |
| FSM2 slope / forcing | No slope/aspect in FSM2; forcing is SW (or Sdir/Sdif with SWPART 1), LW, Sf, Rf, Ta, RH or Qa, Ua, Ps. We must supply slope-corrected irradiance | FSM2 repo file list (`src/` has no terrain module), `docs/FSMuser.tex` (forcing table lines 190-199), `FSM2_TIMESTEP.F90` | VERIFIED |
| SNOWPACK forcing and slopes | Minimum: TA, RH, VW, ISWR and/or RSWR (or NET_SW), ILWR and/or TSS, PSUM and/or HS, TSG or geothermal flux; PSUM_PH optional. Virtual slopes by exposition sector with `radiationOnSlope` | https://snowpack.slf.ch/doc-release/html/requirements.html (v3.7.0); `snowpack/DataClasses.cc` lines ~2507, 3706-3716 (GitLab raw) | VERIFIED |
| SNOWPACK ski penetration | `Pk = min(0.8*43.3/rho_mean, depth_above_crust)` (m), rho_mean = mean density of top 0.3 m, crusts with rho > 500 and >3 cm handled; adapted from Jamieson & Johnston 1998 | `snowpack/StabilityAlgorithms.cc::compPenetrationDepth` (lines ~495-537), used in `Stability.cc` line 161 | VERIFIED (computed). Exposure as an output column NOT checked |
| Open data: regObs | `POST https://api.regobs.no/v5/Search` with `{}` returned observations with no key or header on 2026-11-30; GET on the same path gives 405; swagger paths tried (`/v5/swagger/...`) 404. NVE documentation (https://api.nve.no/doc/regobs/): data user-produced, "as is", credit Regobs.no. NLOD licence NOT confirmed | live call + NVE doc page in web search result | Key-less: VERIFIED. Licence: STILL UNVERIFIED (do not assume NLOD) |
| Open data: LAWIS | `https://lawis.at/lawis_api/public/swagger/` serves Swagger UI (HTTP 200) pointing at `/lawis_api/public/api.php` (OpenAPI 3.0, "Lawis Public API", contact lawis.cartography@univie.ac.at); endpoints /station, /profile, /profile/{id}, /incident etc. list `security: - []` (no auth) plus an optional bearer JWT. But live calls to /profile and /station returned HTTP 500 today (may be transient); params are `startDate`/`endDate` (YYYY-MM-DD) | live header/GET checks + the OpenAPI file | Documented key-less: VERIFIED; actual data retrieval NOT confirmed (500); licence not found |
| Open data: SnowPilot | `https://snowpilot.org/` and the query-feed URL both returned HTTP 403 to a plain client | HEAD/GET | STILL UNVERIFIED (blocked); needs browser or terms check |

### Other corrections to the note

- Birkeland 1998 is a journal paper (Arctic and Alpine Research 30(2):193-199), with a longer title than recalled; references list entry updated here, not above.
- Horton et al. TC paper pages: 1523-1546 (not 1593); the recalled "Horton & Jamieson 2016" could not be identified and should be dropped.
- Raleigh et al. 2013 is in Water Resources Research (not HESS) and its paper title ends "snow model and remote sensing evaluation".
- FSM compaction options described in the note were wrong in kind; see table.
- Cold/melting split in FSM2 is on layer/surface temperature >= Tm; keep the same convention.
- CLM5 constants (c_eta = 450) differ from Crocus (250); do not mix constants from different schemes.

### Recommendation for tonight

1. Settling: implement FSM2 `DENSTY 1` per cohort: tau = 200 h, rho_max = 300 (cold) / 500 (T >= 0 C), start at rho_new from Crocus Eq. 1 (floor 50; cap rho at rho_max) or 100 kg/m3 fixed. Depth = mass/rho. Optionally add the CLM5/Crocus wind-density term. Document that it has no overburden term (as in FSM 1.0).
2. Albedo: implement the FSM prognostic albedo exactly as above with 0.85/0.5, 1000 h / 100 h, 10 kg/m2; state which alpha_max is chosen.
3. Treat sun-crust, surface hoar, facet and rain-crust triggers as HEURISTIC with the Ozeki & Akitaya 200 W/m2 number as the only sourced anchor.
