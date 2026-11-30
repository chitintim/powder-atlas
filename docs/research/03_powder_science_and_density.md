# 03 — The science of powder quality and new-snow density / SLR prediction

Access date for all URLs: 2026-11-30.

Evidence labels used throughout:

- **VERIFIED** = the abstract or page was opened today and the stated fact was read there (or in a search result snippet quoting the page). It does NOT mean the full paper was read.
- **[unverified — recalled]** = from memory of the literature; not opened today. Treat every coefficient so marked as a lead to be checked against the primary source before it goes into code.
- **[constant unconfirmed]** = the functional form is described but the numeric constants are not reproduced here on purpose.

---

## 0. Summary and recommendations

1. **Powder quality is mostly new-snow density plus how that density is arranged in the pack.** Measurable proxies: new-snow density rho_new (kg/m3) = 1000 / SLR (water density 1000 kg/m3), the density *profile* through a storm ("right-side-up" = light on top), post-storm settling, and wind redistribution. Skier language maps onto roughly <70 kg/m3 (very light, SLR > 14), 70-100 (average, SLR 10-14), >120-150 (heavy, SLR < 8). These bins are conventional (Section 1.1), not from one authoritative source.
2. **Best-documented skill gain over operational methods is machine learning with temperature + wind + humidity predictors.** Veals et al. (2025, Weather and Forecasting 40:1825-1838) VERIFIED: random forest, 14 western US mountain sites, MAE 2.94 SLR units, R2 = 0.43, versus existing operational methods MAE 4.01-9.45 and R2 0.04-0.23. Pletcher et al. (2026, WAF 41:317-338) VERIFIED: CONUS-wide random forest from CoCoRaHS + ERA5 profiles, MAE 2.92 vs 3.51-4.76 for operational methods.
3. **Realistic expectation for us:** an MAE of about 2.5-3.5 SLR units on station-observed events for a gradient-boosting model, R2 about 0.4-0.5 for event SLR, with large residual noise that is mostly measurement and settling error, not model error. Do not promise better than that.
4. **Top predictors, consistently:** (i) near-surface / low-level temperature (T, wet-bulb, or max T in the lowest 500 hPa), (ii) wind speed, (iii) humidity (RH / specific humidity), (iv) precipitation rate/amount (HRRR QPF in Veals), plus (v) CAPE as a convection/riming proxy and (vi) solar altitude (day/night, settling during observation). Veals et al. list temperature, wind speed, RH, specific humidity, max solar altitude, CAPE and HRRR QPF as the most skillful (VERIFIED, abstract).
5. **v0 density estimate (usable tonight, no training):** the median of three physics/empirical estimates, with their spread as the uncertainty band: (A) Kuchera-style SLR from max T in surface-500 hPa layer; (B) Hedstrom & Pomeroy (1998) temperature curve; (C) Crocus/Pahaut temperature+wind formula. Details and caveats in Section 5a. A 3-member envelope is more honest than one formula because Helfricht et al. found none of seven parameterizations satisfactory at hourly scale (VERIFIED).
6. **Rain/snow phase decides base elevations.** Use wet-bulb temperature (Stull 2011 closed form), a smooth ramp rather than a hard threshold, and treat the 50 % snow point as variable. Jennings et al. 2018: 50 % rain/snow air-temperature threshold averages 1.0 C (95 % of stations -0.4 to 2.4 C) and depends strongly on RH (VERIFIED).
7. **Gradient boosting design:** quantile loss for P10/P50/P90 SLR; monotone constraints (density non-increasing with decreasing temperature down to about -15 C is NOT globally monotone, so constrain only where physics is clear: density increasing in wind speed, increasing in wet-bulb T above about -10 C); group-by-station and by-season cross-validation; weight by event SWE; SHAP plus a physical decomposition.
8. **Biggest risks:** (a) label noise from settling/compaction between boards, wind undercatch, small events; (b) transferring a US-trained model to Japan/Alps (different microphysics: sea-effect riming in Japan, maritime Alps); (c) training labels in Japan/Alps barely exist in open form. Open question list in Section 7.
9. **Must-reads:** Veals et al. 2025; Pletcher et al. 2026; Alcott & Steenburgh 2010; Roebber et al. 2003; Helfricht et al. 2018 (plus Vionnet et al. 2012 for the Crocus formula).

---

## 1. What skiers mean by quality, tied to measurable quantities

### 1.1 Density classes

Definitions (these are the quantities the app should output):

```
rho_new  [kg/m3]  = 1000 * SWE_new [mm] / HS_new [mm]    (HS_new = new-snow depth)
SLR      [-]      = HS_new / SWE_new = 1000 / rho_new      (water density 1000 kg/m3)
water %  [%]      = 100 * rho_new / 1000 = 100 / SLR
```

Conventional skier classes (the user brief's bins; sources for the exact cut-offs vary and the bins are used here as a communication device, not as a physical law):

| Class | rho_new (kg/m3) | water % | SLR |
|---|---|---|---|
| "Cold smoke" | ~40-70 | 4-7 | 14-25 |
| Average powder | ~80-100 | 8-10 | 10-12.5 |
| Heavy / "Sierra cement" | >120-150 | >12-15 | <8 |

Climatological context VERIFIED today: Helfricht et al. 2018 found an average *hourly* new-snow density of 68 kg/m3 (SD 9) at four Alpine automatic stations after correcting for settling. Alta's SLR median 13.3 (25th-75th percentile 10-18, range 3.6-35.7) is attributed to Alcott & Steenburgh (2010) in a later NOAA/WPC slide deck (secondary source; see Section 4). Alta's median SLR 13.3 corresponds to about 75 kg/m3.

Note the conceptual trap: *a 24-h board measured SLR is a depth/SWE ratio after settling*, so it is systematically higher in density than the instantaneous density of the snow as it fell (Helfricht's point, VERIFIED).

### 1.2 Crystal habit, temperature and supersaturation

- Nakaya diagram (habit as a function of temperature and supersaturation) and the modern synthesis: Libbrecht, K. G. (2005), "The physics of snow crystals", Reports on Progress in Physics 68, 855-895, DOI 10.1088/0034-4885/68/4/R03 [unverified — recalled]. Headline facts [unverified — recalled]: thin plates near -2 C; columns/needles near -5 C; plates again near -10 C; dendrites ("stellar", fernlike) near -15 C at high supersaturation; the branched-growth peak is the physical basis of the "dendritic growth zone (DGZ)" about -12 to -18 C used by forecasters.
- Why this matters for density: stellar dendrites have large surface-to-mass ratio and pack loosely (low density, high SLR). Plates, columns and compact grains pack denser. The *vertical depth* of the DGZ and the strength of lift within it (Cobb & Waldstreicher's idea, Section 2.4) are therefore physically sensible predictors of SLR.
- Caveat: crystals grow in clouds aloft, then fall through warmer/drier or windier air; surface temperature alone is a weak proxy for the growth-region temperature. Hence profile methods (Kuchera, Cobb) and ML with multi-level inputs.

### 1.3 Riming and graupel

Supercooled liquid droplets freezing onto crystals (riming) add mass without adding volume proportionally; heavy riming gives graupel (rho about 300-600 kg/m3 for the particle [unverified — recalled]) and bulk snow densities of 100-200+ kg/m3. Riming is common in orographic and sea-effect (Japan Sea, Great Salt Lake) storms. Observable surrogate: CAPE, low-level instability, cloud-top/low-level temperature above -10 C. The Japan SLR search VERIFIED today turned up a study stating that crystal habit and riming intensity were important factors affecting snowfall density, and proposing a new variable ("CMF density") to estimate snowfall density and SLR (found only via search snippet; authors and DOI not captured, see open questions).

### 1.4 Wet-bulb temperature and the melting layer

- Phase is better predicted by wet-bulb temperature Tw than by dry-bulb T because evaporative/sublimation cooling of falling hydrometeors in dry air lowers the particle temperature. Jennings et al. 2018 VERIFIED: rain/snow 50 % threshold varies 0.7 C (RH 90-100 %) to 4.5 C (RH 40-50 %) in air temperature, i.e. a dry-air snow line sits at much warmer air T.
- Near-surface Tw near 0 to +1 C: snow is wet, density rises sharply (melting aggregates, partial liquid water content) — this is the physically visible "heavy snow" regime and is the main reason density is non-linear in T at the warm end.
- Elevated melting layers (T > 0 C aloft, below that cold surface) cause sleet/freezing rain, not powder. Kuchera's use of max T in surface-500 hPa partly accounts for this (a warm nose cuts SLR).

### 1.5 Wind fragmentation, settling, overburden

- Wind breaks dendrite arms into small fragments that pack densely; density increases with wind speed — present in nearly all fresh-snow density parameterizations (Crocus: sqrt(U) term; Schmucki: wind term; VERIFIED existence via search snippets, see Section 2.6) and in Alcott & Steenburgh's predictors (VERIFIED via search snippet: temperature, wind speed, relative humidity).
- Helfricht et al. VERIFIED: higher new-snow density at the highest, most wind-exposed station.
- Settling: fresh snow compacts under its own weight and by metamorphism. A rule-of-thumb form (viscous compaction): d(rho)/dt = rho * sigma / eta(rho, T), with overburden stress sigma = g * sum(rho_i dz_i) and viscosity eta decreasing with temperature and increasing with density (used in Crocus, SNOWPACK; Vionnet et al. 2012 for Crocus [unverified — recalled]). Practical rule: skiing a storm 12-24 h later, expect density to rise by 10-30 % in the top layer at about -5 C; faster near 0 C [unverified — recalled; no source; treat as qualitative].
- Observation-timing consequence: SLR from a 24-h board that includes settling is biased high in density; boards cleared every 6-12 h are closer to as-fallen density.

### 1.6 Flotation and density gradients ("right-side-up" storms)

- Steenburgh, W. J. (2014), *Secrets of the Greatest Snow on Earth: Weather, Climate Change, and Finding Deep Powder in Utah's Wasatch Mountains and Around the World*, Utah State University Press [unverified — recalled; not opened today]. Related blog: "Wasatch Weather Weenies" (wasatchweatherweenies.blogspot.com) [unverified — recalled].
- Concept [unverified — recalled but physically standard]: a "right-side-up" storm (temperature falling during the storm, lighter snow later, so density decreases upward) leaves a profile where low-density snow lies atop denser snow: soft surface, supportive base, no bottoming out, little slab danger from density inversion. An "upside-down" storm (warming, getting wetter with time) puts dense heavy snow on a light base: poor flotation, increased avalanche risk (cohesive slab on weak layer).
- First-order flotation model that this project can use: depth of penetration of a skier loaded by pressure p = m g / A_ski into snow with strength increasing with density. A standard engineering simplification: bearing pressure p_b ~ c * rho^n (n about 2-3; constant unconfirmed). Skier sinks until p_b(rho(z)) = p. So a profile where rho increases with depth from 60 to 150 kg/m3 over 30 cm yields smooth deceleration; a profile with 150 at top and 60 below (inversion) leads to a "crust-over-air" collapse feel. Proposed app metric: **density gradient index** G = (rho_at_end_of_storm_bottom_third - rho_top_third) / rho_mean; G > 0 = right-side-up. No published single formula adopted here; this is a project-defined diagnostic (flagged as such).
- Quantitative treatments to look for [unverified — recalled]: Wasatch snow-safety studies and Steenburgh's blog discussions of "snow density through the storm"; SNOWPACK/SNTHERM layer-by-layer simulations. See open questions.

---

## 2. SLR / new-snow density prediction methods

### 2.1 Fixed 10:1

- Inputs: none. SLR = 10 => rho_new = 100 kg/m3.
- Skill: Roebber et al. 2003 VERIFIED (search abstract): 45.0 % class accuracy for 10:1 vs 41.7 % for sample climatology and 60.4 % for their ensemble NN; NWS "new snowfall to liquid ratio" approach 51.7 %.
- Failure: no temperature dependence; large errors in Intermountain West (SLR about 13+, VERIFIED for Alta median 13.3) and wet coastal snow (SLR < 8).

### 2.2 Climatological SLR (Baxter, Graves & Moore 2005)

- Baxter, M. A., Graves, C. E., Moore, J. T. (2005), "A climatology of snow-to-liquid ratio for the contiguous United States", Weather and Forecasting 20, 729-744 [unverified — recalled; DOI not confirmed]. Inputs: location and month; a gridded map of mean SLR. Reported values [unverified — recalled]: mean about 13:1 over the CONUS with distribution mode near 10-13 and higher values in the Intermountain West/High Plains, lower near the coasts. No equation. Failure: no event-to-event skill.

### 2.3 Kuchera method

- Origin: Evan Kuchera (then AFWA), developed late 2004; **not formally published** (VERIFIED through search; one source: Pivotal Weather guide, https://home.pivotalweather.com/guides/snowfall: SLR is a linear function of the warmest temperature from surface to 500 hPa, with a breakpoint at 271.16 K; that guide gives no slopes/intercepts).
- Form and constants — **CORRECTED 2026-11-30: the recalled version had the two slopes swapped.** VERIFIED 2026-11-30 (Rosenow, Reeves & Tripp 2023, WAF 38, 2135-2147, DOI 10.1175/WAF-D-22-0202.1, Section 2 item 3; and Veals et al. 2025, WAF 40, Eq. 2, p. 1826, both printing the same piecewise equation):
  ```
  Tmax = max air temperature [K] in the column below 500 hPa (surface up to 500 hPa)
  Tmax >  271.16 K :  SLR = 12 + 2*(271.16 - Tmax)     (warm branch: slope 2, SLR falls fast as it warms)
  Tmax <= 271.16 K :  SLR = 12 +   (271.16 - Tmax)     (cold branch: slope 1)
  ```
  Units: SLR dimensionless (depth/SWE); Tmax in K. No floor or ceiling in the published form (any clip is an implementation choice; the SLR reaches 0 at Tmax = 277.16 K). Kuchera, per the Pivotal Weather guide, explained the 271.16 K break as an attempt to account for melting on the ground in warmer events, aimed at COOP-observer-style totals (VERIFIED, https://home.pivotalweather.com/guides/snowfall). Independent open-source check: the `kuchera_slr` function in github.com/aaronperry-dev/mesoscale-winter-wx-analysis (`thermo.py`) codes `np.where(tmax > 271.16, 12.0 + 2.0 * (271.16 - tmax), 12.0 + (271.16 - tmax))` (third-party, not authoritative; same branches as the two papers).
- Data fit: linear regression of snow depth and liquid-equivalent observations on Tmax (Rosenow 2023, citing E. Kuchera personal communication; Pivotal text describes it as a manual curve fit; VERIFIED). Skill vs obs: Veals 2025 (HRRR inputs, 14 mountain sites): Kuchera R2 = 0.23, MAE = 4.84, "biased high" (VERIFIED, p. 1831-1832); fixed SLR 12 gave MAE 4.01 (which is the lower end of the 4.01-9.45 range in the abstract).
- Failure modes: single predictor; ignores wind and humidity; in the West at high elevation it is known to produce too-high SLR when the max-T level is a mountain layer far from the surface [unverified — recalled]; Kuchera himself targeted COOP-observer-style totals (Pivotal text, VERIFIED).

### 2.4 Cobb & Waldstreicher (2005)

- Cobb, D. K., Waldstreicher, J. S. (2005), "A simple physically based snowfall algorithm", 21st Conf. on Weather Analysis and Forecasting / 17th NWP, AMS, paper 8A.2 [unverified — recalled; URL not opened]. NWS Eastern Region / Cobb & Waldstreicher; a Western Region Technical Attachment describes related methods (TA1303: https://www.weather.gov/media/wrh/online_publications/TAs/TA1303.pdf, surfaced in search, not read).
- Algorithm [unverified — recalled; constants unconfirmed]: for each model layer, assign a temperature-dependent SLR from a lookup table (peak of about 25-30 near -15 C, falling to about 5-10 near 0 C and for very cold temperatures, with an exponentially-fall-off for T > 0 C); weight each layer by the vertical velocity (more weight to layers with stronger ascent) integrated over the saturated layer, with a layer-wise precipitation-rate scaling; output SLR as the weighted mean. The point is physical: where the lift is is where crystals grow; the DGZ gets large weight if it is saturated and ascending.
- Failure modes: ignores surface melting/low-level warm layers (needs a surface cap); sensitive to model omega; ignores wind; known to overshoot SLR in cold downslope events [unverified — recalled].

### 2.5 Roebber et al. (2003) neural net; Ware et al. (2006)

- Roebber, P. J., Bruening, S. L., Schultz, D. M., Cortinas, J. V. (2003), "Improving snowfall forecasting by diagnosing snow density", Weather and Forecasting 18(2), 264-287, DOI 10.1175/1520-0434(2003)018<0264:ISFBDS>2.0.CO;2. VERIFIED (search abstract): ensemble of neural networks classifies snow density into classes (heavy / average / light; class boundaries SLR 1-9, 9-15, >15, VERIFIED 2026-11-30 via Veals et al. 2025 p. 1826); correct class in 60.4 % of cases vs 41.7 % sample climatology, 45.0 % 10:1, 51.7 % NWS approach. Inputs: surface and radiosonde data (VERIFIED: "sufficiency of surface and radiosonde data"), temperatures/humidities at standard levels, vertical-motion proxies [exact feature list unconfirmed]. Data: NWS sounding sites with snowfall observations (VERIFIED via NOAA paper summary).
- Ware, E. C., Schultz, D. M., Brooks, H. E., Roebber, P. J., Bruening, S. L. (2006), "Improving snowfall forecasting by accounting for the climatological variability of snow density", Weather and Forecasting 21, 94-103 [title VERIFIED via search listing; details unverified — recalled]: they make probabilistic use of the density-class forecast.
- Failure: classification (not continuous), regionally trained on mostly central/eastern US; poor in extreme tails.

### 2.6 Station/regional regressions and parameterizations used in snow models

**Alcott & Steenburgh (2010)** — Alcott, T. I., Steenburgh, W. J. (2010), "Snow-to-liquid ratio variability and prediction at a high-elevation site in Utah's Wasatch Mountains", Weather and Forecasting 25, 323-337, DOI 10.1175/2009WAF2222311.1 (DOI VERIFIED via search result; title from memory fits; see search). VERIFIED (secondary summaries): Collins study plot at Alta, 457 events Nov-Apr 1999-2007 (press release); median SLR 13.3, IQR 10-18, range 3.6-35.7 (slide deck citing the paper). Predictors: temperature, wind, RH, SWE. Recalled details [unverified — recalled]: stepwise regression; the strongest predictors were 650-hPa temperature and wind speed (650 hPa is near Alta's 3000 m level) with additional skill from RH and snow water equivalent; reported coefficient of determination of the order of 0.3-0.5 [unconfirmed].
- Wetzel, M. et al. (2004), Steamboat Springs SLR [unverified — recalled; title not confirmed]: used temperature and humidity at the snow-making level and found temperature in the cloud (about -12 to -18 C layer) mattered; not opened.
- Failure modes: single-site, single-gauge; applies to a Wasatch climate only.

**Judson & Doesken (2000)** — "Density of freshly fallen snow in the central Rocky Mountains", Bulletin of the American Meteorological Society 81, 1577-1587 [unverified — recalled; DOI unconfirmed]. Data: ~NWS/COOP observations 1960s-1990s over Colorado [unverified]. Result (recalled): mean new-snow density about 80-90 kg/m3 with high variance; weak correlation with surface T; density was lower at high elevation and in Colorado interior than Front Range foothills. No equation adopted here.

**Hedstrom & Pomeroy (1998)** — CORRECTED citation: Hedstrom, N. R., Pomeroy, J. W. (1998), "Accumulation of intercepted snow in the boreal forest: measurements and modelling", Hydrological Processes 12, 1611-1623 (title and pages as listed in Pomeroy & Brun 2001; the earlier "snow interception" title and page 1625 were wrong). Fresh-snow density formula VERIFIED 2026-11-30 (see addendum for sources; one printed-coefficient discrepancy noted there):
```
rho_new = 67.92 + 51.25 * exp(Ta / 2.59)       [kg/m3]
Ta = air temperature [C]; no floor in the original
```
Gives rho = 119 at 0 C, about 143 at +1 C, about 69 at -10 C, about 68 at -20 C: the curve is almost flat (about 68) below -10 C, so it does NOT produce cold-smoke densities below about 68. Pomeroy & Brun (2001) state "143 kg m-3 at air temperatures of 1 C declining to 68 kg m-3 for temperatures below about -10 C" (VERIFIED). Fitted by Hedstrom & Pomeroy to US Army Corps of Engineers (1956, Central Sierra) and Schmidt & Gluns (1991, BC and Colorado) data, R2 = 0.84, standard error 9.3 kg m-3 (Helfricht et al. 2018, VERIFIED). Helfricht et al. found it overestimates hourly alpine density. Use as a lower anchor only.

**Pahaut (1976) / Crocus (Vionnet et al. 2012)** — Vionnet, V. et al. (2012), "The detailed snowpack scheme Crocus and its implementation in SURFEX v7.2", Geoscientific Model Development 5, 773-791, DOI 10.5194/gmd-5-773-2012. The fresh-snow formula VERIFIED 2026-11-30 (Vionnet et al. 2012, Eq. 1, p. 777; constants stated in the text right after Eq. 3):
```
rho_new = max( 50,  a + b*(Ta - Tfus) + c*sqrt(U) )   [kg/m3]
a = 109 kg/m3,  b = 6 kg/m3/K,  c = 26 (printed unit kg m^-7/2 s^-1/2; dimensionally s^+1/2 is needed for U in m/s)
Ta = air temperature [K], Tfus = 273.16 K, U = wind speed [m/s]; minimum density 50 kg/m3
```
The paper says the parameters "originate from a study carried out by Pahaut (1976) at Col de Porte (1325 m altitude, French Alps)". The paper does NOT state a wind measurement height (forcing wind is just "at a known height"); do not assert 10 m. SNOWPACK's `PAHAUT` option codes the same constants (see addendum). Note this gives 109 kg/m3 at 0 C with zero wind, 49 at -10 C (hits the 50 floor), and +26*sqrt(5) = +58 at U = 5 m/s: wind dominates at mountain-top speeds, which is physically plausible but often too strong for blowing-snow-affected stations.

**Anderson (1976) / Jordan (1991, SNTHERM)** — Anderson, E. A. (1976), "A point energy and mass balance model of a snow cover", NOAA Tech. Rep. NWS 19; Jordan, R. (1991), "A one-dimensional temperature model for a snow cover", CRREL Special Report 91-16 [unverified — recalled]. The temperature-only form rho = 50 + 1.7*(T + 15)^1.5 (T in C) is VERIFIED 2026-11-30 in three open sources (Helfricht 2018 Eq. 5, who attribute it to LaChapelle 1962; SNOWPACK `Laws_sn.cc`; CLM5 Tech Note Eq. 8.21b), but the Anderson (1976) and Jordan (1991) originals were NOT opened, so the attribution to Anderson stays unverified. CORRECTION: the recalled "50 kg/m3 colder than -15 C" is wrong for CLM5 (van Kampenhout et al. 2017): below -15 C density rises again (see addendum). Jordan's SNTHERM wind-dependent form is printed in Helfricht 2018 Eq. 6 but garbled in the text I could extract: STILL UNVERIFIED, do not implement.

**Lehning et al. 2002 / Schmucki et al. 2014 / Zwart** — SNOWPACK. Lehning, M. et al. (2002), "A physical SNOWPACK model for the Swiss avalanche warning. Part II: Snow microstructure", Cold Regions Science and Technology 35, 147-167 [unverified — recalled]; Schmucki, E., Marty, C., Fierz, C., Lehning, M. (2014), "Evaluation of modelled snow depth and snow water equivalent at three contrasting sites in Switzerland using SNOWPACK simulations driven by different meteorological data input", Cold Regions Science and Technology 99, 27-37 (VERIFIED via search that a Schmucki 2014 paper on SNOWPACK exists, but this one is NOT the new-snow-density paper; the new-snow-density parameterization reference is only partially located). VERIFIED 2026-11-30 from the SNOWPACK source, `snowpack/Laws_sn.cc`, function `SnLaws::newSnowDensityPara` (https://gitlabext.wsl.ch/snow-models/snowpack/-/raw/master/snowpack/Laws_sn.cc, about lines 1060-1150), and from Helfricht et al. 2018 Eqs. 8-9. The ZWART/Schmucki form is a power law 10^(...) in T, RH and wind (constants in the addendum); LEHNING_NEW is a polynomial in T, surface T, RH, wind. LICENCE CORRECTION: the file header states GNU GPL version 3 or later (not LGPL). Re-implement from the published equations; do not copy the code.

**Helfricht et al. (2018)** — Helfricht, K., Hartl, L., Koch, R., Marty, C., Olefs, M. (2018), "Obtaining sub-daily new snow density from automated measurements in high mountain regions", Hydrology and Earth System Sciences 22, 2655-2668 (VERIFIED: title, journal, volume/page-start 22/2655 from URL; first-author name from memory). VERIFIED: hourly new snow density from automated snow-depth/SWE at four Alpine stations; mean 68 kg/m3, SD 9, accounting for settling; seven existing parameterizations tested, none satisfactory (most overestimated); wet-bulb T regressions significant only for single periods and stations; higher density at the most wind-exposed, highest station.

**Kajikawa (1989)** (Japan, northern Honshu): VERIFIED 2026-11-30 (PDF read): Yamaguchi, S., Sato, A., Lehning, M. (2004), "Application of the numerical snowpack model (SNOWPACK) to the wet-snow region in Japan", Annals of Glaciology 38, Eq. 1: rho_new = 3.6*VW - 0.2*TA + 62 (kg m-3; TA air temperature, VW wind speed; units not printed beside the equation, taken to be C and m/s; the SNOWPACK code option `NIED` uses the same constants with TA in C, VW in m/s, clipped to 30-250 kg/m3). Original: Kajikawa, M. (1989), "Relationship between new snow density and shape of snow crystals", Seppyo 51(3), 178-183 (in Japanese; not opened). Note the very weak temperature term: this is a wind-and-riming-driven wet-snow-region fit, not a cold-smoke model.

**Meløysund** — Meløysund, V. et al. (2007), "Forecasting snow density" or similar, Norwegian snow density [unverified — recalled; not confirmed]. Not used.

### 2.7 Operational / NWP handling

- **NWS NBM SLR**: CORRECTED/VERIFIED 2026-11-30 (Veals et al. 2025, p. 1826): NBM uses four methods, 850-700 hPa thickness (global ensembles only), Cobb, MaxTAloft and Roebber; Kuchera is NOT used in NBM; NBM v4.2 added a melting factor based on surface wet-bulb temperature and 1-h precipitation rate (Rudack et al. 2024). Weights remain unread. Earlier note: MDL document at https://www.weather.gov/media/mdl/SLR.pdf was fetched but unreadable (compressed PDF); do not rely on weights. Open question.
- **HRRR/RAP**: variable-density snow (snowfall depth uses SLR as a function of low-level temperature and, in later versions, hydrometeor species) — Benjamin et al. [citation unverified — recalled]. Pivotal text VERIFIED: NAM and RAP/HRRR snow depth are functions of 2-m AGL temperature only. Environment Canada GDPS/RDPS: near-ground T and wind (Bélair et al. 2003 eq. 24, VERIFIED mention only).
- **ECMWF**: snowfall in IFS is reported as SWE; snow density on the ground evolves via a single-layer snow scheme with a fresh-snow density depending on temperature (Dutra et al. 2010, "An improved snow scheme for the ECMWF land surface model", J. Hydrometeorology 11, 899-916 [unverified — recalled]). Implication: ECMWF/ICON/GFS output is SWE, so SLR must be applied downstream, as we plan.
- **Thompson microphysics** (WRF/HRRR): snow bulk density function of diameter; not a surface SLR [unverified — recalled].

### 2.8 Recent ML (VERIFIED)

**Veals et al. (2025)** — Veals, P. G., Pletcher, M., Schwartz, A. J., Chase, R. J., Harnos, K., Correia, J., Wessler, M. E., Steenburgh, W. J. (2025), "Predicting Snow-to-Liquid Ratio in the Mountains of the Western United States", Weather and Forecasting 40(10), 1825-1838, DOI 10.1175/WAF-D-24-0233.1. VERIFIED (abstract page, NOAA repository https://repository.library.noaa.gov/view/noaa/71982):
- Data: manual measurements of new snowfall and new SWE from 14 mountain sites ("carefully collected").
- Models: multiple linear regression (MLR) and random forest (RF).
- MLR with only wind speed and temperature (from ERA5, GFS or HRRR) already beat existing methods; adding more variables improved it.
- Best predictors: temperature, wind speed, relative humidity, specific humidity, max solar altitude angle in the observation period, CAPE, HRRR QPF.
- RF: R2 = 0.43, MAE = 2.94; operational methods: R2 0.04-0.23, MAE 4.01-9.45.
- Not read: filtering thresholds, CV scheme, sample size (try the author PDF at https://www.inscc.utah.edu/~u0813947/sharing/Veals_etal_2025_v1.5.pdf — returned 404 today; NOAA PDF too large for the fetch tool, exceeded 10 MB). A WPC seminar PDF exists (20240109_Veals_Improving_SLR_Forecasts.pdf, WPC HMT site) — not read.

**Pletcher et al. (2026)** — Pletcher, M. D., Veals, P. G., Chase, R. J., Hilberg, S. D., Newman, N., Rosenow, A. A., Steenburgh, W. J. (2026), "Snow-to-Liquid Ratio Prediction over the Contiguous United States Using Machine Learning", Weather and Forecasting 41(2), 317-338, DOI 10.1175/WAF-D-25-0124.1. VERIFIED (https://repository.library.noaa.gov/view/noaa/73136): RF trained on CoCoRaHS snowfall obs + station geography + ERA5 vertical profiles; applied to HRRR; MAE 2.92 vs operational 3.51-4.76; outperforms within regional snow climates; struggles with very high (>20) and very low (<5) SLR, which in the eastern CONUS correspond to cold-calm and warm-windy conditions.

**Japan / Europe**: no published ML SLR for Japan or the Alps was found today. VERIFIED relevant non-ML: Helfricht et al. (Alps, hourly); Kajikawa (1989) (Honshu formula). Other names from the brief (Ishizaka; NIED snow density studies; Jennings/Molotch rain-snow) are partly covered below; Ishizaka and NIED were NOT opened today.

### 2.9 Rain-snow partitioning

- Jennings, K. S., Winchell, T. S., Livneh, B., Molotch, N. P. (2018), "Spatial variation of the rain-snow temperature threshold across the Northern Hemisphere", Nature Communications 9, 1148, DOI 10.1038/s41467-018-03629-7. VERIFIED (search summary): 29-year observational dataset, 17.8 million records, 11,924 stations; 50 % threshold average 1.0 C air T, range -0.4 to 2.4 C for 95 % of stations; strong RH effect; continental sites warmest thresholds; coastal cooler.
- Jennings et al. 2018 also provide binary logistic models with coefficients (Supplementary Table 2), and Wang et al. (2019) give a Tw sigmoid; both VERIFIED 2026-11-30, constants in the addendum.
- Wang, Y.-H., Broxton, P., Fang, Y., Behrangi, A., Barlage, M., Zeng, X., Niu, G.-Y. (2019), "A wet-bulb temperature-based rain-snow partitioning scheme improves snowpack prediction over the drier western United States", Geophysical Research Letters 46, 13825-13835, DOI 10.1029/2019GL085722 (VERIFIED 2026-11-30: authors, pages, DOI, text read via NOAA repository copy).
- Harpold, A. A. et al. (2017), "Rain or snow: hydrologic processes, observations, prediction, and research needs", Hydrology and Earth System Sciences 21, 1-22 [unverified — recalled].
- Stull, R. (2011), "Wet-bulb temperature from relative humidity and air temperature", Journal of Applied Meteorology and Climatology 50, 2267-2269, DOI 10.1175/JAMC-D-11-0143.1 (pages 2267-2269 and DOI VERIFIED via Crossref 2026-11-30). Closed form: coefficients VERIFIED 2026-11-30 against the open SNOWPACK implementation `wetBulbTempStull` in `Laws_sn.cc` (lines ~1029-1045); the paper itself was not obtainable as text; validity range from the NCL documentation quoting the abstract:
```
Tw = T*atan[0.151977*(RH + 8.313659)^0.5] + atan(T + RH) - atan(RH - 1.676331)
     + 0.00391838*RH^1.5*atan(0.023101*RH) - 4.686035
T [C], RH [%]; valid for RH 5-99 % and T -20 to +50 C except combined low humidity and cold; errors about -1 to +0.65 C, mean absolute error < 0.3 C (NCL docs quoting the abstract); standard sea-level pressure only (1013.25 hPa).
```
For mountain elevations use pressure-aware Tw (psychrometric iteration) rather than the sea-level fit.
- Japan note: the Japan Sea coast and Hokkaido see snow at air T near 0 to +2 C with high RH (near-saturated, maritime), so a Tw about 0 to +1 C is near the 50 % point, and snow is heavy (SLR 5-9) in the low plains. Alps: rain/snow line sensitivity is the main uncertainty at base elevations (about 1000-1800 m). [qualitative; unverified — recalled]

---

## 3. Which predictors matter, skill, noise handling and filters

### 3.1 Predictor ranking (synthesis)

Rank ordered by agreement among sources:

1. Temperature (surface, low-level, or max T aloft): all methods. Veals: in top list VERIFIED. In RF terms, "temperature" may be several correlated variables (T2m, T700, T850, ...).
2. Wind speed: Veals VERIFIED (MLR with only wind and T beat existing operational methods); Alcott & Steenburgh VERIFIED (via snippets: T, wind, RH); Crocus, SNOWPACK, Helfricht (wind-exposed station denser) VERIFIED/partly.
3. Humidity (RH, specific humidity): Veals VERIFIED; Jennings VERIFIED for phase.
4. Precipitation rate / amount: HRRR QPF in Veals VERIFIED; SWE in Alcott & Steenburgh (recalled).
5. Convective/riming proxy (CAPE): Veals VERIFIED.
6. Solar altitude/day-night (proxy for settling and melt during a long interval): Veals VERIFIED.
7. Thermodynamic profile shape/vertical motion (DGZ depth, omega): Cobb [unverified — recalled]; absent from Veals list.
8. Station geography (elevation, latitude): Pletcher includes station location data VERIFIED.

Exact importance values (permutation or Gini) were not read.

### 3.2 Skill (VERIFIED unless noted)

| Study | Target | MAE (SLR) | R2 | Baselines |
|---|---|---|---|---|
| Veals 2025 RF | western US mountain manual obs, 14 sites | 2.94 | 0.43 | operational 4.01-9.45 MAE; R2 0.04-0.23 |
| Pletcher 2026 RF | CONUS CoCoRaHS | 2.92 (abstract; 2.91 in text for the 2022/23-2023/24 HRRR validation) | 0.32 (text) | operational 3.51-4.76 (Cobb 3.51, R2 0.16; thickness 3.81; MaxTAloft 4.75-4.76) |
| Veals 2025 baselines | same 14 sites, HRRR inputs | Cobb 4.29, MaxTAloft 6.51, Roebber 9.45, Kuchera 4.84, fixed SLR 12 = 4.01 | 0.04, 0.17, 0.23, 0.23, 0.0 | MLR V1 (wind + T): MAE about 3.25-3.27, R2 0.32 |
| Roebber 2003 NN | 3-class accuracy | n/a | n/a | 60.4 % vs 45.0 % (10:1), 51.7 % NWS, 41.7 % climatology |
| Helfricht 2018 | hourly rho_new | n/a | n/a | seven parameterizations: none adequate, most overestimated |

Expectation for our model [project judgment]: MAE of 2.5-3.5 SLR units on event SLR, R2 about 0.3-0.5; Quantile coverage to be tested. Skill over climatology depends on region: more in Intermountain West where wind/T matter.

### 3.3 Handling measurement noise (what to do, grounded where possible)

- Veals: "carefully collected" manual measurements (VERIFIED) — implies quality screening; thresholds not read. Pletcher: CoCoRaHS (volunteer; 24-h board, noisier) — large N makes up for noise [unconfirmed N].
- Recommended filters for station pairs (project proposal, values to be tuned and not from a confirmed source):
  - minimum new SWE: >= 5 mm (0.2 in) per observation (small events dominate SLR variance and rounding error: 1 mm SWE error in 5 mm is 20 %);
  - minimum new-snow depth: >= 5 cm (resolution of ruler about 1 cm, 0.5 in);
  - exclude observations with precipitation phase flags rain/mixed or Tw > +1 C at observation time;
  - observation interval <= 24 h; prefer 6-12 h; flag intervals with wind > 10 m/s (undercatch: gauge catch efficiency can drop to 50 % at 8-10 m/s without shielding [unverified — recalled]);
  - drop SLR > 50 or < 3 as probable errors (Alta's observed range 3.6-35.7 and 24-h record 50 per Alcott & Steenburgh secondary source VERIFIED).
- Use SWE-weighted loss so that errors in big events count more (proportional to the quantity skiers care about: depth of snow).
- Treat settling explicitly: if using HS differences from snow-depth sensors, correct for compaction (Helfricht VERIFIED approach: considered settling of new snow and the old snowpack).

---

## 4. SLR climatology for our regions

VERIFIED today:
- Alta, Utah (Collins plot): median 13.3, IQR 10-18, min-max 3.6-35.7 (secondary citing Alcott & Steenburgh 2010).
- Alps (four automatic stations, hourly): mean rho_new 68 kg/m3, SD 9, i.e. SLR about 15 at hourly scale; compare 24-h boards: higher density (SLR about 10-12) [unverified — recalled; hourly vs daily gap qualitatively supported by Helfricht].
- Japan: only bulk (not new-snow) numbers found: max seasonal snow density near Japan Sea coast plains in March about 0.57 g/cm3 in Hokkaido vs 0.36 in Honshu (search snippet; context unclear — may be mixed plains data); 480 kg/m3 used for estimating total snow amount. These are NOT new-snow density.

[unverified — recalled; to be filled by data analysis]:
- Colorado: mean new-snow density about 80-90 kg/m3 (SLR 11-12.5) (Judson & Doesken 2000).
- Sierra Nevada: maritime, SLR about 8-11 (denser; warmer storms; "Sierra cement").
- Hokkaido interior (Niseko, Furano, Kamui): cold continental-origin air crossing the Japan Sea gives low-density snow SLR 15-20+ in cold outbreaks; Honshu Japan Sea side (Hakuba, Myoko, Nozawa): wetter, SLR about 8-14, high riming; Kajikawa formula intended for the wet region.
- Northern French Alps: lower-density (SLR 12-16) in cold NW outbreaks; heavy in southerly Mediterranean (retour d'est) events; large rain/snow line sensitivity.
Each of the above needs a citation before publication; the project should compute these from open station data instead.

---

## 5. Proposal for powder-atlas

### 5a. v0 physics-based density estimate (usable tonight)

Inputs per resort x elevation band x aspect from forecast model (e.g. ECMWF/ICON/GFS): surface (band-adjusted) T and RH, Tw, T at 850/700/600/500 hPa, wind speed, precip.

Step 1 — phase (rain fraction f_rain from wet-bulb):
```
p_snow = clip( (T_hi - Tw) / (T_hi - T_lo), 0, 1 )      with T_lo = 0.0 C, T_hi = +2.0 C  (heuristic ramp; project-defined)
```
Reasoning: Jennings shows 50 % at air T about +1 C on average (VERIFIED); Tw is lower than air T when RH < 100 %, so a Tw ramp 0 to +2 C is a defensible v0, but constants are not from a confirmed source. Calibrate later against station phase obs.

Step 2 — density members (kg/m3), temperatures in C unless stated:
```
Tmax_K = max(T_surf, T850, T700, T600, T500) + 273.15            # layers within lowest 500 hPa, use only those above ground level
(A) SLR_K = 12 + 2*(271.16 - Tmax_K)  if Tmax_K > 271.16 else 12 + (271.16 - Tmax_K);   rho_A = 1000 / clip(SLR_K, 4, 30)     # Kuchera; branches CORRECTED, VERIFIED 2026-11-30 (Rosenow 2023; Veals 2025 Eq. 2); the clip [4, 30] is project-defined
(B) rho_B = 67.92 + 51.25*exp(T_air_C / 2.59)                                                                                  # Hedstrom & Pomeroy 1998; VERIFIED 2026-11-30 (see addendum)
(C) rho_C = max(50, 109 + 6*T_air_C + 26*sqrt(U_ms))                                                                          # Pahaut / Crocus, Vionnet 2012 Eq. 1; VERIFIED 2026-11-30 (T_air_C = Ta - 273.16 K; wind height not specified in the paper)
```
Then:
```
rho_v0  = median(rho_A, rho_B, rho_C)         # point estimate
rho_lo, rho_hi = min(...), max(...)           # envelope as crude uncertainty
rho_eff = rho_v0 + (1 - p_snow) * (rho_wet - rho_v0),  rho_wet = 250 (wet slush; project-defined)   # blend toward wet snow in marginal phase
```
Powder score ingredients: rho_eff (lower is better), p_snow, SWE (amount), and the density-gradient index of Section 1.6 (over the storm, using hourly rho_eff).

Clip: rho in [40, 250] kg/m3 (project-defined; SNOWPACK clips its parameterisations to 30-250). All three members were source-checked on 2026-11-30 (see addendum). Phase ramp constants (T_lo = 0, T_hi = +2 C, rho_wet = 250) remain project-defined; published alternatives with real coefficients are in the addendum (Wang 2019 Tw sigmoid; Jennings 2018 logistic).

Known weaknesses of v0: no riming term, no profile/lift (DGZ) term, wind term likely over-responds at ridgelines (use wind at slope height, not summit), no settling.

### 5b. Gradient-boosting SLR model: features and reasoning

Target: log(SLR) (symmetric multiplicative error), or SLR with quantile loss. Features (reasoning in parentheses):

| Feature | Reasoning / monotone constraint |
|---|---|
| T2m (or T at station), Tw surface | warm -> denser; +1 monotone for density above about -10 C only; mark unconstrained below that (non-monotone: densities rise again below -15 C in some data) |
| T850, T700, T600, T500, Tmax-aloft | profile; Kuchera-like; cap |
| DGZ depth and RH within -12..-18 C layer | dendrite growth; (+) SLR |
| Mean omega in DGZ, max omega | Cobb weighting |
| Wind speed (10 m) and 700/850 hPa wind | fragmentation, +density; monotone increasing density |
| RH surface, specific humidity | Veals VERIFIED top-list |
| Wet-bulb depression | sublimation cooling; phase |
| CAPE, low-level lapse rate | riming/convection (Veals VERIFIED CAPE) |
| Precip rate, event SWE | rate related to compaction by weight and riming; monotone? no |
| Melting-level height, warm-nose indicator | surface-layer melting |
| Solar altitude (max during window), hour of day | Veals VERIFIED; settling/melt |
| Elevation, latitude, aspect, distance to coast, Sea-effect flag | regional climate; Pletcher includes geography VERIFIED |
| Region / country indicator | domain shift Japan/Alps/US |
| Observation interval length | label-noise covariate; use as feature but fix at 24 h or 12 h at prediction |

Monotone constraints worth imposing: density non-decreasing in wind speed; density non-decreasing in Tw above -10 C (use a piecewise feature split). Do not constrain others.

### 5c. Baselines, metrics, validation

Baselines to beat (in order): (1) 10:1; (2) station/month climatology; (3) Kuchera; (4) Cobb (needs omega, may only be available for NWP); (5) Roebber-style classes (as class accuracy); (6) the v0 median of A/B/C; (7) Veals et al. MLR (wind + temperature) as a "simple strong baseline" (VERIFIED exists; coefficients not read — refit our own MLR with the same two predictors).

Metrics: MAE and RMSE of SLR and of rho_new; bias; R2; class accuracy (heavy/avg/light); pinball loss and interval coverage for P10/P90; SWE-weighted MAE; depth error: |predicted depth - observed depth| for SWE; skill score SS = 1 - MAE_model / MAE_baseline vs Kuchera and 10:1; stratified by event size, by T bin (< -10, -10..-3, > -3), and by SLR tail (<5, >20 — Pletcher's failure regions VERIFIED).

Validation scheme:
- Group K-fold by station (leave-station-out) to test spatial transfer, and group by season (leave-season-out, or forward chaining) to test temporal transfer; nested for hyper-parameters; never random split (autocorrelated events from one storm are in many neighbours).
- Report a leave-region-out test (train US, test Alps/Japan) to quantify domain shift honestly.
- Event-size weighting: weights proportional to sqrt(SWE) or SWE, capped.
- Drift check: ERA5 (reanalysis) training vs NWP forecast inference mismatch: Pletcher trains on ERA5 and applies to HRRR VERIFIED — replicate and test.

### 5d. Uncertainty and explanation

- Quantile regression with LightGBM/XGBoost (objective quantile at alpha = 0.1, 0.5, 0.9) with monotone non-crossing post-processing; conformalized quantile regression for calibrated coverage. Report P10-P90 SLR band and probability of "cold-smoke" (rho < 70) and "heavy" (rho > 120) classes.
- Explanations: SHAP (TreeSHAP) values per forecast, grouped into physical components: temperature (T, Tw, Tmax), wind, moisture, lift/microphysics (omega, DGZ, CAPE), terrain/region. Display "this storm is light because: cold (-8 C) +X, calm winds +Y, deep DGZ +Z".
- Pair ML output with the v0 physics members so the user sees "physics says 75-110, model says 85 (P10 65, P90 120)".

---

## 6. Reference list (with status)

VERIFIED today (abstract/summary page read):
1. Veals, P. G., Pletcher, M., Schwartz, A. J., Chase, R. J., Harnos, K., Correia, J., Wessler, M. E., Steenburgh, W. J. (2025). Predicting Snow-to-Liquid Ratio in the Mountains of the Western United States. Weather and Forecasting 40(10), 1825-1838. https://doi.org/10.1175/WAF-D-24-0233.1 (page: https://repository.library.noaa.gov/view/noaa/71982).
2. Pletcher, M. D., Veals, P. G., Chase, R. J., Hilberg, S. D., Newman, N., Rosenow, A. A., Steenburgh, W. J. (2026). Snow-to-Liquid Ratio Prediction over the Contiguous United States Using Machine Learning. Weather and Forecasting 41(2), 317-338. https://doi.org/10.1175/WAF-D-25-0124.1 (page: https://repository.library.noaa.gov/view/noaa/73136).
3. Roebber, P. J., Bruening, S. L., Schultz, D. M., Cortinas, J. V. (2003). Improving snowfall forecasting by diagnosing snow density. Weather and Forecasting 18(2), 264-287. DOI 10.1175/1520-0434(2003)018<0264:ISFBDS>2.0.CO;2 (search listing/abstract; https://core.ac.uk/download/194263759.pdf).
4. Jennings, K. S., Winchell, T. S., Livneh, B., Molotch, N. P. (2018). Spatial variation of the rain-snow temperature threshold across the Northern Hemisphere. Nature Communications 9, 1148. https://doi.org/10.1038/s41467-018-03629-7.
5. Helfricht, K., et al. (2018). Obtaining sub-daily new snow density from automated measurements in high mountain regions. Hydrology and Earth System Sciences 22, 2655-2668. https://hess.copernicus.org/articles/22/2655/2018/ (author list not captured today).
6. Alcott, T. I., Steenburgh, W. J. (2010). Snow-to-liquid ratio variability and prediction at a high-elevation site in Utah's Wasatch Mountains. Weather and Forecasting 25, 323-337. https://doi.org/10.1175/2009WAF2222311.1 (only secondary summaries read).
7. Pivotal Weather (n.d.). Snow Maps, Algorithms, and Winter Precipitation. https://home.pivotalweather.com/guides/snowfall (Kuchera description; no coefficients).

Recalled only [unverified — recalled]:
8. Baxter, M. A., Graves, C. E., Moore, J. T. (2005). A climatology of snow-to-liquid ratio for the contiguous United States. Weather and Forecasting 20, 729-744.
9. Cobb, D. K., Waldstreicher, J. S. (2005). A simple physically based snowfall algorithm. 21st Conf. Weather Analysis and Forecasting, AMS.
10. Ware, E. C., Schultz, D. M., Brooks, H. E., Roebber, P. J., Bruening, S. L. (2006). Improving snowfall forecasting by accounting for the climatological variability of snow density. Weather and Forecasting 21, 94-103.
11. Judson, A., Doesken, N. (2000). Density of freshly fallen snow in the central Rocky Mountains. Bulletin of the American Meteorological Society 81, 1577-1587.
12. Hedstrom, N. R., Pomeroy, J. W. (1998). Accumulation of intercepted snow in the boreal forest: measurements and modelling. Hydrological Processes 12, 1611-1623 (corrected 2026-11-30; density formula read via Helfricht 2018 and Pomeroy & Brun 2001, original not opened).
13. Vionnet, V., et al. (2012). The detailed snowpack scheme Crocus and its implementation in SURFEX v7.2. Geoscientific Model Development 5, 773-791. https://doi.org/10.5194/gmd-5-773-2012.
14. Anderson, E. A. (1976). A point energy and mass balance model of a snow cover. NOAA Tech. Rep. NWS 19; Jordan, R. (1991). A one-dimensional temperature model for a snow cover (SNTHERM). CRREL Special Report 91-16.
15. Lehning, M., Bartelt, P., Brown, B., Fierz, C., Satyawali, P. (2002). A physical SNOWPACK model for the Swiss avalanche warning, Part II: Snow microstructure. Cold Regions Science and Technology 35, 147-167. Schmucki et al. (2014) as in text.
16. Libbrecht, K. G. (2005). The physics of snow crystals. Reports on Progress in Physics 68, 855-895.
17. Steenburgh, W. J. (2014). Secrets of the Greatest Snow on Earth. Utah State University Press.
18. Stull, R. (2011). Wet-bulb temperature from relative humidity and air temperature. J. Appl. Meteor. Climatol. 50, 2267-2269.
19. Wang, Y.-H., et al. (2019). A wet-bulb temperature-based rain-snow partitioning scheme improves snowpack prediction over the drier western United States. Geophysical Research Letters 46.
20. Harpold, A. A., et al. (2017). Rain or snow: hydrologic processes, observations, prediction, and research needs. Hydrology and Earth System Sciences 21.
21. Kajikawa, M. (1989) new-snow density formula (Japan), as cited in a SNOWPACK Japan study (Annals of Glaciology; Cambridge Core, link surfaced in search, not opened).
22. Dutra, E., et al. (2010). An improved snow scheme for the ECMWF land surface model. J. Hydrometeorology 11, 899-916.

---

## 6b. Verification addendum (2026-11-30)

Scope: every constant used by the v0 density estimate (Section 5a) and the rain/snow and wet-bulb helpers was re-checked today against papers or open-source code actually read. Scratch copies of the sources are in the session scratchpad (not part of the repo). "Code lines" refer to the file as served by gitlabext.wsl.ch master on 2026-11-30.

### Verification table

| Formula | Constants | Units / variables | Source actually read | Status |
|---|---|---|---|---|
| Kuchera SLR | breakpoint 271.16 K; Tmax > 271.16: 12 + 2*(271.16 - Tmax); Tmax <= 271.16: 12 + (271.16 - Tmax) | Tmax [K] = max temperature in the column below 500 hPa; SLR dimensionless | Rosenow, Reeves, Tripp 2023, WAF 38:2135-2147, DOI 10.1175/WAF-D-22-0202.1 (Section 2, item 3; PDF https://repository.library.noaa.gov/view/noaa/55878/noaa_55878_DS1.pdf); Veals et al. 2025 WAF 40, Eq. 2 p. 1826 (https://repository.library.noaa.gov/view/noaa/71982); Pivotal Weather guide for the 271.16 K rationale | CORRECTED (slopes swapped: old "Tmax <= 271.16 -> slope 2, Tmax > 271.16 -> slope 1" is wrong; new "Tmax > 271.16 -> slope 2, Tmax <= 271.16 -> slope 1"). Tmax = "maximum temperature in a column below 500 hPa" (the papers do not say "surface" explicitly; implementations use 2 m up to 500 hPa) |
| Hedstrom & Pomeroy fresh snow density | 67.92, 51.25, 2.59 | rho [kg m-3], T air [C] | Helfricht et al. 2018 HESS 22:2655, Eq. 3 (https://hess.copernicus.org/articles/22/2655/2018/hess-22-2655-2018.pdf) prints 67.92 + 51.52*exp(T/2.59); Pomeroy & Brun 2001 (https://www.inscc.utah.edu/~campbell/snowdynamics/reading/Pomeroy.pdf, Section 2.2.1) quote 143 at +1 C and 68 below about -10 C; VIC model `snow_utility.c` (https://hydroshare.ornl.gov/files/9505/CONUSVIC4/vic411/snow_utility.c) codes 67.9 + 51.3*exp(T/2.6) | VERIFIED with a source conflict: Helfricht prints 51.52, VIC rounds to 51.3. 51.25 reproduces both Pomeroy & Brun's "143 at 1 C" (143.3) and the VIC rounding; 51.52 gives 143.9, so 51.52 is judged a transposition in Helfricht. The equation image in Pomeroy & Brun could not be extracted as text and the original paper was not opened. Authoritative for implementation: 51.25. Stated validity range: none found in the sources read; sources describe it for dry snow, about -10 to +1 C; fitted R2 0.84, SE 9.3 kg m-3. Citation corrected (see 2.6). VIC's code comment attributes the same formula to "Lundberg and Pomeroy (1998)" (likely a mis-attribution) |
| Crocus / Pahaut fresh snow density | a = 109, b = 6, c = 26, minimum 50 | rho [kg m-3]; Ta air temperature [K] relative to Tfus = 273.16 K; U wind [m s-1]; c printed as kg m^-7/2 s^-1/2 | Vionnet et al. 2012 GMD 5:773, Eq. 1 and the text under Eq. 3, p. 777 (https://gmd.copernicus.org/articles/5/773/2012/gmd-5-773-2012.pdf); SNOWPACK `PAHAUT` option, `Laws_sn.cc` lines 1111-1113: `rho_hn = 109. + 6.*(IOUtils::C_TO_K(TA) - Constants::meltfreeze_tk) + 26.*sqrt(VW);` | VERIFIED. Wind height and temperature height are NOT specified in the paper (forcing at "a known height"); the 50 minimum is stated ("The minimum snow density is 50 kg m-3"). Origin: Pahaut 1976, Col de Porte |
| Temperature-only new-snow density (LaChapelle 1962 / Anderson 1976 form) | 50 + 1.7*(T+15)^1.5 for -15 < T <= +2 C | T [C] | Helfricht 2018 Eq. 5 (attributed to LaChapelle 1962); CLM5 Tech Note Eq. 8.21b (https://escomp.github.io/CTSM/_sources/tech_note/Snow_Hydrology/CLM50_Tech_Note_Snow_Hydrology.rst.txt); SNOWPACK `VANKAMPENHOUT` option | VERIFIED as a formula. Anderson (1976) / Jordan (1991) originals not opened: attribution to Anderson STILL UNVERIFIED |
| CLM5 new-snow density (van Kampenhout et al. 2017, JAMES 9:2583-2600, DOI 10.1002/2017MS000988) | rho_T = 50 + 1.7*17^1.5 for Tatm > Tf + 2; 50 + 1.7*(Tatm - Tf + 15)^1.5 for Tf - 15 < Tatm <= Tf + 2; -3.833*(Tatm - Tf) - 0.0333*(Tatm - Tf)^2 for Tatm <= Tf - 15 (Eq. 8.21b). Wind: rho_w = 266.861*((1 + tanh(W/5))/2)^8.8 for W > 0.1 m/s (Eq. 8.21c). rho_sno = rho_T + rho_w (Eq. 8.21a) | Tatm [K], W = 10 m wind [m s-1] | CLM5 Tech Note Snow Hydrology, equations 8.21a-c as above; SNOWPACK `VANKAMPENHOUT` option (uses -3.8328 for the linear term, caps at 450 kg m-3) | VERIFIED. CORRECTION: below -15 C density increases again (it equals 50 at -15 C, about 85 at -30 C), it is not "50 below -15". Note the wind term reaches 267 kg m-3 at high wind and was tuned for Greenland/polar snow; do not use at face value for alpine powder |
| SNOWPACK LEHNING_NEW (Lehning et al. 2002, as modified) | rho = 90 + 6.5*TA + 7.5*TSS + 0.26*RH + 13*VW - 4.5*TA*TSS - 0.65*TA*VW - 0.17*RH*VW + 0.06*TA*TSS*RH; if TA < -10: rho = min(rho, 90*(1 + 0.05*(TA + 10))); if VW > 5: rho = 90 + (rho - 30)*0.9; clip 30-250 | TA, TSS (snow surface temperature) in C; RH in % (code multiplies the fraction by 100); VW m/s | `Laws_sn.cc` lines 1076-1093 | VERIFIED in code. SOURCE CONFLICT: Helfricht 2018 Eq. 9 prints the same polynomial for Lehning et al. 2002 with intercept 70 (not 90) and no cold or wind adjustments. The code (`LEHNING_NEW`, "ad-hoc wind and temperature effects") is what SNOWPACK runs; the published 2002 paper itself was not opened. Do not implement without reading Lehning 2002 |
| SNOWPACK ZWART / Schmucki et al. 2014 | rho = 10^(3.28 + 0.03*TA - 0.36 [only if TA >= -14] - 0.75*asin(sqrt(RH)) + 0.3*log10(VW)); VW floored at 2 m/s; RH fixed at 0.8 in the code; clip 30-250 | TA [C], RH fraction, VW [m s-1] | `Laws_sn.cc` lines 1102-1109 (comment cites the 2007 MSc thesis of C. Zwart, https://zenodo.org/records/8138302, not opened); Helfricht 2018 Eq. 8a/8b (Schmucki et al. 2014; text extraction garbled but shows 3.28, 0.03, -0.75 arcsin, log10 u, and the -14 C split) | VERIFIED in code, consistent with Helfricht's printed form. Helfricht set RH = 0.8 and u >= 2 m/s following Schmucki. The published Schmucki et al. 2014 paper was not opened |
| SNOWPACK NIED / Kajikawa 1989 | rho = 62 + 3.6*VW - 0.2*TA, clip 30-250 | TA [C], VW [m s-1] | `Laws_sn.cc` lines 1115-1117; Yamaguchi, Sato & Lehning 2004, Ann. Glaciol. 38, Eq. 1 (https://resolve.cambridge.org/core/services/aop-cambridge-core/content/view/D21E5F068C92A2DCD86C1FC7C912A5B0/S0260305500256115a.pdf) | VERIFIED. Original Kajikawa 1989 (Seppyo 51(3):178-183) not opened |
| SNOWPACK licence | GNU General Public Licence v3 or later (header of `Laws_sn.cc`, lines 6-18) | n/a | `Laws_sn.cc` header | CORRECTED (was "LGPL"). Re-implement from published equations; do not copy |
| Jennings et al. 2018 rain/snow threshold | Mean 50 % air-temperature threshold 1.0 C over 6883 stations; 95 % of stations -0.4 to 2.4 C; by RH bin (Ts at 50 %): 4.5 (40-50 %), 3.7 (50-60), 2.8 (60-70), 2.2 (70-80), 1.4 (80-90), 0.7 C (90-100 %); about 0.8 C lower per +10 % RH; by pressure: 1.9 (60-70 kPa), 1.7 (70-80), 1.3 (80-90), 0.9 C (90-105 kPa); Japan thresholds typically above the hemispheric mean | Ts = air temperature (2 m) [C] | Nature Commun. 9:1148 (https://pmc.ncbi.nlm.nih.gov/articles/PMC5861046/), Results and Fig. 2 caption | VERIFIED |
| Jennings et al. 2018 logistic models | p_snow = 1/(1 + exp(alpha + beta*Ts + gamma*RH [+ lambda*Ps])). Univariate: alpha -1.54, beta 1.24. Bivariate: alpha -10.04, beta 1.41, gamma 0.09. Trivariate: alpha -12.80, beta 1.41, gamma 0.09, lambda 0.03 | Ts [C], RH [%], Ps [kPa]; units not stated in the table. Check: with Ts in C and RH in %, the bivariate model's 50 % point is 2.33 C at RH 75 %, 4.25 C at 45 %, 1.06 C at 95 %, consistent with the paper's 2.2 / 4.5 / 0.7 C bin values | Supplementary Table 2 (https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-018-03629-7/MediaObjects/41467_2018_3629_MOESM1_ESM.docx); equations 2-4 in Methods (PMC copy); coefficients trained on 5000 random obs, mean of 250 runs | VERIFIED (coefficients as printed; units by consistency check). Trivariate Ps units not stated and the check was not run: do not use the trivariate form without reading the Methods |
| Wang et al. 2019 Tw sigmoid | fs = 1/(1 + a*exp(b*(Tw + c))); a = 6.99e-5, b = 2.0 K-1, c = 3.97 K | Tw printed as "[K]"; the 50 % point is Tw = ln(1/a)/b - c = 0.81 only if Tw is in C (in kelvin the formula gives fs = 0 everywhere), so use Tw in C. Tw solved iteratively from Ta, vapour pressure and surface pressure (wet-bulb depression, Shuttleworth 2012) | GRL 46:13825-13835, DOI 10.1029/2019GL085722, Section 2.2, Eq. 1-2 (https://repository.library.noaa.gov/view/noaa/54993) | VERIFIED; unit ambiguity resolved by the calculation above (an inference, not stated in the paper). Fitted to Behrangi et al. 2018 snowfall probability vs Tw, 547 stations poleward of 35 degrees N/S. Pressure-aware, unlike Stull |
| Stull 2011 wet bulb | Tw = T*atan(0.151977*sqrt(RH + 8.313659)) + atan(T + RH) - atan(RH - 1.676331) + 0.00391838*RH^1.5*atan(0.023101*RH) - 4.686035 | T [C], RH [%]; standard sea-level pressure; valid RH 5-99 %, T -20 to 50 C except low-RH-and-cold; error -1 to +0.65 C, MAE < 0.3 C | `wetBulbTempStull` in `Laws_sn.cc` lines 1029-1045 (clamps RH to 0.1-100 %); validity and error from NCL docs (https://www.ncl.ucar.edu/Document/Functions/Contributed/wetbulb_stull.shtml) quoting the paper's abstract; journal text itself NOT read (Crossref confirmed 50:2267-2269) | VERIFIED (coefficients identical to the previously recalled set). Not pressure-aware: at ski-resort elevations (pressure 700-850 hPa) compute Tw with a psychrometric iteration instead, or accept an unquantified error |
| MaxTAloft SLR (NBM, for reference) | 0.0000045*T^5 + 0.0004432*T^4 + 0.0130903*T^3 + 0.0585968*T^2 - 1.8150809*T + 5.9805722 (digits as printed in extraction; "0.000 004 5" etc.) | TMax = max temperature [C] between 610 m AGL and 400 hPa; SLR capped near 22 | Veals et al. 2025 Eq. 1 p. 1826 | VERIFIED (extraction only; not needed for v0) |
| Veals et al. 2025 skill | RF (V3): R2 0.43, MAE 2.94; MLR V1 (wind + T, ERA5): GFS 0.32/3.27, HRRR 0.32/3.25; V4 (observed SWE instead of QPF): R2 0.54, MAE 2.64. Baselines (HRRR inputs): Cobb 0.04/4.29, MaxTAloft 0.17/6.51, Roebber 0.23/9.45, Kuchera 0.23/4.84, fixed SLR 12: 0.0/4.01, NDFD 0.18 R2 | R2 and MAE of SLR | WAF 40(10):1825-1838, text read (https://repository.library.noaa.gov/view/noaa/71982): abstract, pp. 1827-1832 | VERIFIED. Previous wording "operational methods MAE 4.01-9.45" included a fixed SLR 12 baseline. Details: 14 sites, 2 Oct 2018-30 Apr 2024, Nov-Apr only, about 2700 observations after filters (Table 1 per-site N: 48 to 444); filters: snowfall > 5.08 cm and SWE > 0.28 cm, SLR = 10.0 removed (186 obs), SLR <= 2 or > 50 removed; manual board observations 1-2 times daily, SWE by core; predictors: T, Q, RH, wind speed at 400 m AGL steps from surface to 4800 m AGL, cloud-top temperature, max solar altitude angle, QPF (or observed SWE), lapse rates 1-5 km AGL, CAPE; atmospheric means over the observing period; validation: random 60/40 train/test split repeated 1000 times (temporally adjacent obs allowed in both sets, so skill is optimistic compared with leave-station-out) |
| Pletcher et al. 2026 skill | RF MAE 2.92 (abstract) / 2.91 (text), R2 0.32; Cobb MAE 3.51 R2 0.16; thickness MAE 3.81 R2 -0.06; MaxTAloft MAE 4.75-4.76 R2 -0.41 | | WAF 41(2):317-338 (https://repository.library.noaa.gov/view/noaa/73136), abstract and text read | VERIFIED. Observations: CoCoRaHS sites that confirmed core-sample SWE (921 sites from 1182 survey responders); filters: LPE >= 2.79 mm and snowfall >= 5.09 cm, SLR exactly 10, < 2 or > 50 removed; features: T, wind speed, RH, Q at 300-2400 m AGL in 300 m steps, plus station geography; top permutation importances T at 1500, 1800, 1200, 2100, 2400 m AGL; 100 random 60/40 splits of 21 training cool seasons, temporally separate test period. Total N not extracted |

### Regional climatology (item 9)

| Region | Value | Source read | Status |
|---|---|---|---|
| Alps (4 automatic stations, hourly) | mean rho_new 68 kg m-3, SD 9 after settling correction; most of seven tested parameterisations overestimate; wet-bulb regressions r2 > 0.5 only for single periods; no parameterisation reproduced the observed variability with satisfactory significance | Helfricht, Hartl, Koch, Marty, Olefs 2018, HESS 22:2655-2668 abstract read | VERIFIED |
| Western US mountain sites (14) | mean/median SLR "around 12, 13 or even 14" at many sites; PVC (Wasatch) lower than BCC; STV higher than SNQ (+300 m) | Veals 2025 Section 3a | VERIFIED (qualitative; per-site numbers in Fig. 2 not extracted) |
| Colorado/Wyoming (6 sites) | site-average new-snow density 72-103 kg m-3; individual events 10-257 kg m-3; density-temperature r = 0.52 | Judson & Doesken, BAMS 81:1577-1587 (2000); numbers seen only in a search snippet of the Colorado Climate Center report abstract (Climatology Report 99-2, https://mountainscholar.org/handle/10217/169849), not the BAMS text | Snippet only: treat as STILL UNVERIFIED for citation |
| Nagaoka, Japan (Japan Sea side, 1-2 h samples) | aggregates mainly about 30-70 kg m-3 up to about 100; graupel up to 143; minimum 17.9 | Ishizaka et al. 2016, The Cryosphere 10:2831-2845, text read via pdftotext (https://tc.copernicus.org/articles/10/2831/2016/tc-10-2831-2016.pdf); lines near "Density mainly ranges between approximately 30 and 70" | VERIFIED for those events; not a climatology |
| Utah / Alta | median SLR 13.3, IQR 10-18, range 3.6-35.7, 457 events 1999-2007 | Secondary only (see Section 4); Alcott & Steenburgh 2010 abstract not found; a 2009 conference abstract and a 2021 AGU abstract (median 12.3-13.3 at five sites) surfaced via search snippets | STILL UNVERIFIED at primary level |
| Hokkaido, Hokuriku averages; Col de Porte new snow; Sierra; Swiss HN/HNW | none found | Lejeune et al. 2019 ESSD 11:71-88 (DOI confirmed via Crossref; its text contains no new-snow density statistics in a keyword search); J-STAGE Seppyo hits not opened | STILL UNVERIFIED |

### Corrections made in this note

1. Kuchera branch slopes swapped (Section 2.3, 5a).
2. Hedstrom & Pomeroy title and pages corrected (2.6, reference 12); constants confirmed with a 51.25 vs 51.52 print conflict recorded above.
3. SNOWPACK licence is GPL v3+, not LGPL.
4. CLM5 below -15 C is not constant 50 kg m-3.
5. NBM does not use Kuchera.
6. Veals 2025 "MAE 4.01-9.45" range includes a fixed SLR 12 baseline; Kuchera is 4.84.
7. Lehning (2002) intercept conflict (70 in Helfricht vs 90 in SNOWPACK code) recorded, not resolved.

### Safe to implement tonight with a citation

Kuchera (corrected), Hedstrom & Pomeroy, Crocus/Pahaut, CLM5 temperature term (if wanted), Stull wet bulb (sea-level only), Jennings bivariate logistic, Wang Tw sigmoid (Tw in C). Hold: Lehning 2002, Jordan, Anderson attribution, Trivariate Jennings, regional climatologies.

---

## 7. Open questions

1. Obtain and read the full text of Veals 2025 and Pletcher 2026 (the tool could not fetch the 10 MB+ PDF; try the DOI landing pages or the AMS open copies): exact filter thresholds, N, feature importance ranking, CV design, which operational method got which MAE.
2. Confirm Kuchera, Cobb and NBM-SLR equations/weights from open implementation code (e.g. NWS NBM documentation, open weather libraries) and replace all [unverified — recalled] constants in 5a.
3. Confirm Hedstrom & Pomeroy (1998) and Crocus (Vionnet 2012) constants from source; confirm the exact wind height and clip limits.
4. Find the SNOWPACK new-snow-density source code and the Schmucki/Zwart formulation.
5. Locate open, station-level fresh-snow SLR data for Japan (JMA, NIED, university snow-survey data; Ishizaka and Kajikawa works) and the Alps (SLF/IMIS, MeteoSwiss, Meteo-France, Austrian ZAMG) so Japan/Alps models are not extrapolated from the US.
6. Find a quantitative treatment of right-side-up vs upside-down storms and ski flotation (penetration-vs-density relationship), if one exists in the literature.
7. Decide whether the DGZ/omega predictors are available from the chosen forecast models at the needed resolution, and whether to train on ERA5 and infer on ECMWF IFS/ICON/GFS.
8. How best to handle the training-inference mismatch of terrain: model grid elevation vs resort band elevations (lapse-rate adjustment of T and RH; pressure-level selection for Kuchera at 3000 m summits).
