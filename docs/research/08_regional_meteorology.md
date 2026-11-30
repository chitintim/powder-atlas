# 08 — Regional snowfall meteorology for Japan and the French Alps, as computable rules

Status: research draft, written 2026-11-30. Scope: Japan (Hokkaido, Tohoku, Niigata/Nagano), French Alps, and Alta/Snowbird as benchmark. Output: transparent features and "why" text for the powder-atlas engine.

## 0. How to read the evidence tags

Every claim carries one of these tags. Access date for all URLs is 2026-11-30.

- **VERIFIED** — I read the source text (PDF or page) today and the statement is in it.
- **VERIFIED-snippet** — seen only in a search-engine excerpt/summary of the page today, not read in full. Treat as probable, re-read before shipping.
- **[unverified — recalled]** — from memory of the literature; no source opened today. Do not ship a threshold on this basis without checking.
- **[E]** — expert guess to validate (physically motivated, no citation). Used heavily in the per-resort tables.
- **[blog/agency]** — a forecaster rule of thumb from a blog, press briefing or agency page, not a paper; the page is named.

Where a number differs between sources, the range is given.

---

## 1. Summary and recommendations

1. **Sea-effect on the Sea of Japan is far less instability-limited than Great Lakes lake-effect.** Fetch is up to ~850 km (Lake Superior ~400 km), SST in December is roughly 10–15 °C [Steenburgh & Nakai 2020, Fig. 3, VERIFIED for qualitative pattern; exact SST range from the figure was not read]. Any "SST − T850 ≥ 13 K" test will be passed in nearly every cold-air outbreak, so it is a gate, not a ranker. Rank by T500/T700/T850, wind, moisture and mountain Froude number instead.
2. **The only agency numbers found are in a JMA Fukuoka press briefing (Watanabe 2024-12-03), VERIFIED.** Rain/snow and heavy-snow guidance by level: 850 hPa −6 °C snow; −9 °C heavy snow in mountains; −12 °C heavy snow on plains; 700 hPa −15/−18/−20 °C; rough "heavy snow" winter-monsoon rule 500 hPa ≤ −30 °C, 700 hPa ≤ −20 °C, 850 hPa ≤ −10 °C. This briefing is Kyushu-oriented. The "500 hPa ≤ −36 °C = major" number in the brief was NOT found in anything I read; do not use it.
3. **Boundary-layer wind speed and direction decide satoyuki (lowland) vs yamayuki (mountain) snow** (Steenburgh & Nakai 2020; Veals et al.), VERIFIED. For a given direction, inland penetration and orographic enhancement grow with the 950–800 hPa wind speed. This is the key lever for resort-vs-coast snow, and it is computable from profile data.
4. **L-mode bands (weak directional shear, wind-parallel) vs T-mode (strong shear)** and the **JPCZ landing between 133° and 139°E** are VERIFIED. JPCZ detection from a single point is not possible; it needs a small upstream grid (section E).
5. **France: Météo-France says rain/snow limit sits ~200–400 m below the 0 °C isotherm** (VERIFIED partial text; the page notes it is a rule of thumb). Snow holding 50–200 m above the limit and "snow possible up to ~800 m under iso0" come from a search summary only (VERIFIED-snippet).
6. **Retour d'est**: a low between the Balearics and Corsica/Sardinia, 1–3 events per winter, favours Haute-Maurienne (east of Bonneval) and Haute-Tarentaise near the Italian border, with totals falling away from the border (skipass.com explainer, VERIFIED-snippet; blog/agency-type source, not Météo-France).
7. **Utah benchmark**: Alcott et al. (2012) VERIFIED — the common 16 °C lake-minus-700 hPa threshold is too high in mid-winter (events observed at 12.4 °C), and a seasonal threshold plus RH850–700 is better. Useful as a methodological template for the Sea of Japan too.
8. **Weakest parts of this document**: all per-resort favourable sectors, SLR numbers, wind-closure thresholds, foehn thresholds, the retour-d'est index thresholds, the Massif assignment of French resorts, and "coarse-model under-prediction factors". These are [E] and are listed in section 9.
9. **Recommendation for implementation**: build features as continuous scores 0–1 from piecewise-linear ramps (not hard thresholds), expose each ramp's parameters in config with the source tag, and backtest against stations (AMeDAS snow depth in Japan; S2M/Crocus massif snow for France) before turning any [E] value into a user-visible claim. Keep the "why" text conditional on features actually firing.
10. **High-res availability**: JMA MSM 5 km / LFM 2 km and Météo-France AROME ~1.3–1.5 km exist and are open or partly open; AROME HD via Open-Meteo lacks upper-level pressure data above ~100 m (search summary), so profile-based indices for France need ARPEGE/ICON/ECMWF levels. See section D.

---

## A. Japan: sea-effect snowfall and its regimes

### A1. Large-scale setting — winter monsoon, 西高東低 (seikō-tōtei)

- The East Asian winter monsoon runs November–March; its mid-latitude component features the Siberian–Mongolian high over Asia and the Aleutian low over the North Pacific, producing frequent cold-air outbreaks with westerly to northerly flow over the Sea of Japan. VERIFIED: Steenburgh & Nakai (2020), BAMS 101(1), E58–E75 (section "The Sea of Japan region and climate"), https://doi.org/10.1175/BAMS-D-18-0335.1 (text read via https://par.nsf.gov/servlets/purl/10196266).
- Climate numbers (JMA 1981–2010 normals as quoted in the same paper), VERIFIED: Joetsu 635 cm/yr, Jan peak, monthly liquid-equivalent > 400 mm in Dec–Jan; Tsunan (452 m) 1,349 cm/yr, Jan 443 cm; Aomori 669 cm; Sapporo 597 cm; Sukayu Onsen (890 m, Hakkoda) 1,764 cm (sum of monthly means, not an official JMA mean); Kutchan (176 m, base of Mt. Niseko) 1,062 cm with January 291 cm. The paper concludes January in the mountains of Honshu and Hokkaido near the Sea of Japan is "the surest bet for deep powder" in the world (abstract).
- Season: Dec–Feb dominates; Joetsu peak in January; monthly seasonal cycle "limited" at Aomori and Sapporo (VERIFIED, same paper). The claim that bamboo-grass (sasa) terrain needs ~1–1.5 m of base to cover is a skier rule of thumb with no source found: [E].

**Computable proxy for 西高東低 (point data):** the surface pressure pattern is not directly a point variable. Option: ask the API for MSLP at two fixed points (e.g., ~43N 132E continental side and ~43N 146E Pacific side) and compute `pg_index = MSLP_west − MSLP_east`, then treat it as continuous. No threshold is sourced: [E]. Cheaper and sourced alternative: use the 850/500 hPa temperatures and the 925–700 hPa wind direction at the resort itself as the "winter-monsoon regime" detector (W–NW flow plus T850 ≤ −6 °C).

### A2. Air-mass modification and fetch

- Fetch across the Sea of Japan for NW flow is up to ~850 km vs ~400 km for Lake Superior; SST declines westward and poleward, warm where the Tsushima Current flows along the west coast of Honshu, cold where the Liman Current flows along the Asian coast; SST falls 2–5 °C from December to February (largest decline off north Honshu); sea ice in the Tartary Strait covers on average ~3% of the sea at its February maximum. VERIFIED, Steenburgh & Nakai (2020).
- Sea-effect systems are "deeper" than Great Lakes systems and are modulated by coastal geometry and topography (abstract, VERIFIED).
- JMA Fukuoka points out that, for the same upper-air temperature, higher Sea of Japan / Tsushima Strait / Yellow Sea SST means more evaporation and more cloud; SST was above normal in recent years (slide "大雪予想の目安 ～冬型気圧配置2", Nov 20 SST anomaly map). VERIFIED, [blog/agency]: 渡邉剛 (Watanabe T.), 福岡管区気象台 予報課, 「雪に関する情報と九州の降雪特性 ～報道機関向け」, 2024-12-03, https://www.data.jma.go.jp/fukuoka/gyomu/file/20241203_yuki-jyoho.pdf (text extracted with pdftotext).
- Great Lakes lake-effect instability thresholds: the Alcott et al. (2012) Great Salt Lake climatology states that forecasters commonly use a 16 °C lake–700 hPa temperature difference, but events occurred in winter at only 12.4 °C, and a seasonally varying (quadratic) threshold is better. VERIFIED: Alcott, Steenburgh, Laird (2012), "Great Salt Lake–effect precipitation: observed frequency, characteristics, and associated environmental factors", Wea. Forecasting 27, 954–971, https://www.inscc.utah.edu/~krueger/5230/GSLE.pdf. The same paper's forecast aid: probability of GSLE rises with "excess" lake−700 hPa ΔT over the seasonal threshold and with RH850–700; >80% for ΔTexcess ≥ 8 °C and RH850–700 ≥ 90%; higher probabilities for 290–360° 700 hPa flow (VERIFIED, from sections read).
- The "lake–850 hPa ≥ 13 K" criterion that Tim's brief mentions: I believe it comes from Holroyd (1971) and is used in Niziol et al. (1995) for the Great Lakes (Niziol, Snyder, Waldstreicher 1995, "Winter weather forecasting throughout the eastern United States. Part IV: Lake effect snow", Wea. Forecasting 10, 61–77). [unverified — recalled]. I did not open either paper. Use "≥ 13 K" only as a coarse gate and label it recalled.

**Implication for the engine.** For SST ≈ 10–14 °C (Dec–Jan) and T850 between −6 and −15 °C, ΔT(SST−T850) ranges ~17–29 K, T700 about −15 to −25 °C gives ΔT(SST−T700) ~ 25–38 K (my arithmetic). Both would always pass the Great Lakes gates; the Sea of Japan gate therefore must be set high enough to discriminate, and no source gives such a number. Use JMA's level thresholds (section A5) as the discriminator and keep ΔT as an additive term [E].

### A3. Cloud bands: L-mode, T-mode, JPCZ

- Boundary-layer horizontal rolls give bands aligned along (weak directional shear) or across (strong shear) the mean boundary-layer flow; in Japan these are L-mode and T-mode; both may occur at once over the Sea of Japan. L-mode ≈ "type-II" wind-parallel bands of Niziol et al. (1995); T-mode bands are rare over the Great Lakes. VERIFIED, Steenburgh & Nakai (2020).
- JMA Fukuoka characterizes L-mode: strong wind, low temperature, dry; T-mode: large vertical wind difference. VERIFIED, [blog/agency] (Watanabe 2024).
- **JPCZ**: forms from flow interaction with the Korean Highlands and differential surface heating between the Korean Peninsula and the western Sea of Japan; "typically extends downstream from near the base of the Korean Peninsula, reaching the coast of Honshu between 133° and 139°E"; mesovortices and L→T transition near it; cloud top near 6 km, heavy snowfall, taller than other sea-effect systems. VERIFIED, Steenburgh & Nakai (2020) (cites Nagata, Asai, Eito et al. 2010).
- JMA Fukuoka describes JPCZ as convective, relatively warm and moist, and associated with heavy snow, thunder and snow accretion; flow wrapping around mountains converges downstream. VERIFIED, [blog/agency] (Watanabe 2024).
- Wind direction caveat (JMA Fukuoka, VERIFIED, [blog/agency]): with NW low-level wind the cloud area is affected by the lee of the Korean Peninsula (adiabatic warming suppresses convection, cloud advances with difficulty); with W wind it is not affected and cloud streams in more easily. This is stated for the Kyushu/western Japan context; its transferability to Hokkaido/Tohoku is untested here.
- Where JPCZ lands: Hokuriku (Fukui–Ishikawa–Toyama) and Niigata for landing near ~136–139°E. Whether it lands on the Myoko/Joetsu coast vs Wakasa/Hokuriku shifts with the synoptic wind direction: [E]. Tohoku and Hokkaido typically see the Siberian-coast "Mt. X" band (Sikhote-Alin) and Okhotsk convergence bands (Steenburgh & Nakai 2020, VERIFIED) rather than the JPCZ.

### A4. Yamayuki vs satoyuki

- Magono et al. (1966) distinguished satoyuki (heavier lowland accumulation: inversion near mountain top, clouds confined to windward lowlands, graupel at the coast, lightly rimed crystals inland) from yamayuki (heavier mountain accumulations). VERIFIED via Steenburgh & Nakai (2020). Original: Magono, Nakamura, Ohhata, Ōkawa? — authors list not verified; cite as "Magono et al. 1966" [unverified — recalled for full author list/venue].
- For a given direction (e.g., 290°), inland penetration and orographic enhancement of sea-effect precipitation increase with mean 950–800 hPa wind speed (Veals et al. 2019 Fig. 7, as described by Steenburgh & Nakai). VERIFIED. Fig. 7 stratifies by wind speed ≤ 8.8, 11.5–13.6 and ≥ 16.4 m/s at 290° (VERIFIED text of caption).
- Veals, Steenburgh, Yamaguchi (2019) "Factors affecting the inland and orographic enhancement of sea-effect snowfall in the Hokuriku region of Japan" — nine events, C-band radar, ERA5, gauges; nondimensional mountain height Ĥ is associated with the pattern. VERIFIED-snippet (EGU/AMS abstract summary); journal and volume [unverified — recalled: Mon. Wea. Rev. 147]. Companion: Veals, Steenburgh, Nakai, Yamaguchi (2020), "Intrastorm variability of the inland and orographic enhancement of a sea-effect snowstorm in the Hokuriku region of Japan", Mon. Wea. Rev. 148, doi 10.1175/MWR-D-19-0390.1; VERIFIED-snippet (event 2–7 Feb 2010; incident-flow strength controls enhancement).
- Synoptic signatures (satoyuki: trough/cold core near or just overhead, weak low-level wind, cold 500 hPa; yamayuki: strong pressure gradient, trough already east, stronger wind) are standard in Japanese forecasting textbooks [unverified — recalled]. I did not find a J-STAGE/JMA page with explicit thresholds. Open item: locate JMA 予報技術研修テキスト or a SOLA/J. Meteor. Soc. Japan article.
- Recommended computable proxy: `inland_reach = clip((U_BL − 6)/(14 − 6), 0, 1)` where U_BL is the 950–800 hPa mean wind speed; the 6 and 14 m/s anchors are chosen from the Veals bin edges (8.8 vs 16.4 m/s) and are [E]. Combine with Froude number (see A6).

### A5. JMA level thresholds linking temperature to snow type and heavy snow

From Watanabe (2024), JMA Fukuoka RMO press briefing, VERIFIED text of slides (https://www.data.jma.go.jp/fukuoka/gyomu/file/20241203_yuki-jyoho.pdf), [blog/agency]:

| Quantity | Value | Slide context |
|---|---|---|
| Rain vs snow, winter pressure pattern | −6 °C at ~1500 m (850 hPa) ⇒ snow at the surface (lapse correction 0.6–1.0 °C per 100 m worked through: −6 + 9 = +3 °C at the surface) | 雨と雪の判別 |
| Rough heavy snow, winter pattern | 500 hPa ≤ −30 °C, 700 hPa ≤ −20 °C, 850 hPa ≤ −10 °C | 大雪予想の目安 冬型 1 |
| Snow table (2021-01-08/09 Kyushu event) | snow: surface 3 °C, 850 −6, 700 −15; heavy snow in mountains: 0 °C, −9, −18; heavy snow on plains: −3 °C, −12, −20 | 雪予想の目安 |
| South-coast low (南岸低気圧) | snow with 850 hPa ≤ 0 to −3 °C, lower-level warmth tolerated; evaporative cooling of precipitation into dry northerlies on the north side of the front lowers surface temperature | 雪になる目安 南岸低気圧 |
| Heavy-snow pattern types | 1 winter pattern with L-mode streets; 2 JPCZ; 3 south-coast low | 代表的な大雪パターン |

Cross-check: a JMA Fukuoka search summary of a Dec 2020 JMA document quotes "−9 °C line at ~1500 m = guide for heavy snow on plains"; this agrees with the −9 to −12 range. VERIFIED-snippet (https://www.jma.go.jp/jma/press/2012/24b/20201224_nenmatsu_nenshi_kishou_besshi.pdf was only a search result, not read). An 850 hPa −11.7 °C, 700 hPa −23.5 °C, 500 hPa −41.1 °C sounding (Wajima, Feb 2018 Fukui heavy snow) was quoted in a search summary; VERIFIED-snippet, indicates that extreme Hokuriku events have T500 well below −36 °C. The brief's "500 hPa ≤ −36 °C = major" is not located.

Caveats: (1) thresholds are for lowland snowfall warning in warm southern districts; resort elevation 1000–2000 m is colder, so snow occurs there at warmer 850 hPa values; (2) density/wetness depend on near-surface T, not on these numbers.

**Feature recipe (`cold_outbreak_strength`):**
```
s500 = ramp(T500, -24 -> -36)      # 0 at -24, 1 at -36 (-30 as "heavy" midpoint)  [anchors: JMA -30 sourced; endpoints E]
s700 = ramp(T700, -12 -> -24)      # JMA -15/-18/-20 sourced; endpoints E
s850 = ramp(T850,  -4 -> -14)      # JMA -6/-9/-12 sourced; endpoints E
cold_outbreak_strength = mean(s500, s700, s850)
```
The functional form (mean of ramps) is [E]; the midpoints are JMA. Validate against AMeDAS 24-h snowfall.

### A6. Orographic blocking and wind-direction dependence

- Moist Froude number / nondimensional mountain height: Veals et al. use Ĥ = N h / U (VERIFIED-snippet: abstract mentions "nondimensional mountain height Ĥ"). Standard theory: Ĥ > 1 ⇒ flow blocked/deflected, Ĥ < 1 ⇒ flow over; Smith & Barstad (2004) linear theory is the reference model (citation in D). Exact Hokuriku values not read.
- Recipe from pressure-level data (applicable anywhere): `N² = (g/θ̄)·(θ700 − θ925)/(z700 − z925)` (θ from T and p; z from geopotential), `U = mean wind speed 925–700 hPa` projected on the cross-barrier direction, `h` = effective barrier height above upstream plain (config per resort). `Fr = U_perp/(N h)`. Thresholds Fr ≈ 1 (block) and ≥ 1.5 (over-flow) are textbook conventions [unverified — recalled]; use as ramp anchors [E]. For moist neutral conditions use N_m instead (not computable simply from points; ignore).
- Resort-specific direction effects (sector tables are in E; these are the physical explanations): resorts on west-facing coast ranges (Niseko, Kiroro, Rusutsu, Myoko, Arai, Kagura) are favoured when the BL wind crosses the barrier roughly perpendicular and strong enough to carry cloud over the first ridge; interior resorts (Furano, Tomamu, Asahidake, Shiga Kogen) rely on stronger flow to carry snow inland, and typically see colder, drier snow with smaller totals (the inland-decline of graupel and updraft strength is VERIFIED, Steenburgh & Nakai 2020; "lighter" is [E]).
- Hakuba: sits at the east foot of the northern Japan Alps (Hida range, >3,000 m, VERIFIED elevation, Steenburgh & Nakai 2020, text of Fig 1b discussion) with the Itoigawa gap to the NW; Tim's brief suggests partial shadowing. No source found for the Hakuba-specific direction dependence: [E].

### A7. Hokkaido vs Honshu density and temperature

- At Nagaoka, the typical surface temperature during winter precipitation is ~0 °C (Yamaguchi et al. 2013, cited), producing large rimed dendritic aggregates and abundant graupel; precipitation frequency peaks at 2-m T near 0 °C; precipitation type is highly temperature sensitive. VERIFIED, Steenburgh & Nakai (2020). Graupel up to a third of January precipitation along the central Honshu coast (Mizuno 1992, cited in the same paper); graupel layers can be weak avalanche failure layers (Abe 2004, cited). VERIFIED.
- Hokkaido vs Honshu SLR: not found. Qualitative knowledge: Hokkaido colder and drier ("champagne"); Honshu denser and wetter, especially at lower elevations like Kagura/Yuzawa [E]. No sourced SLR values. Placeholder ranges for the UI must be flagged [E]: Hokkaido 12–20:1, Honshu high-elevation 8–14:1, Honshu low-elevation/Kagura 6–10:1.
- Climate trend: JMA reports annual maximum snow depth declining at low-elevation Sea of Japan sites by 13.8%/decade in western Honshu, 12.3%/decade central Honshu, 3.3%/decade northern Honshu/Hokkaido (1962–2017), with no significant trend at high elevations (Steenburgh & Nakai 2020, citing JMA 2018, Ishii & Suzuki 2011). VERIFIED.

### A8. South-coast lows (nangan teikiatsu), rain events, warm sectors

- JMA Fukuoka: south-coast lows bring snow mostly north of the low from mid-level cloud with ascent, wetter and warmer than winter-pattern snow; warning types heavy wet snow ("ボタ雪") and snow accretion; threshold 850 hPa ≤ 0 to −3 °C; evaporative cooling matters. VERIFIED, [blog/agency].
- SOLA study of south-coast cyclones (Tsukuba record) notes that low-level warm moist 850 hPa advection ahead of the cyclone matters and heavy inland precipitation tends to occur when the cyclone is occluding. VERIFIED-snippet (search summary of a SOLA 2016 paper; title/authors not recorded, re-find).
- For Honshu Sea-of-Japan-side resorts in mid-winter, rain at base occurs when a warm sector / pre-frontal southerly pushes T850 above ~−3 to 0 °C: threshold [E], consistent with the JMA (snow ≤ −6 at 850 for plains winter pattern; snow tolerated to 0 to −3 °C in south-coast lows, which is an ascent/evaporation-cooled situation). Use T850 > −3 °C and freezing level above resort mid-mountain as `rain_risk`.
- Pacific-side resorts affected by south-coast lows: Kanto-Koshin (outside target list apart from Kagura at the Niigata–Gunma border, which can be affected), and interior Tohoku (Appi, Zao, Geto from the Pacific side). [E]

### A9. Special Japan topics

- **Juhyo (snow monsters, Zao/Hakkoda):** supercooled droplets freeze on Aomori todomatsu (Abies mariesii) branches, blown snow fills gaps; growth is directed with the wind; needs consistent wind direction, evergreen conifers and snowfall. VERIFIED-snippet (MLIT tourist-board PDF and gov-online summary in search results, no quantitative thresholds). Proposed feature `rime_flag`: T at ridge-top (~850 or 700 hPa depending on resort summit) between −2 and −10 °C, wind ≥ 10 m/s, cloud (RH ≥ 90%) — all numbers [E]. Hakkoda/Zao ridge-top winter monsoon wind and in-cloud time are the plausible inputs.
- **Wind and visibility:** strong winds cause lift closures and whiteouts; sources for closure thresholds not found. Use `bl_wind_850 ≥ 15 m/s` (rule-of-thumb [E]) to raise a "lift closure / low visibility likely" caution. JMA issues "暴風雪" warnings (storm-snow) as a category, VERIFIED-snippet (listed in the Watanabe slide as 代表される注警報: 大雪, 暴風雪, 低温, 着雪 for winter pattern).
- **Kagura/Yuzawa:** NW/N flow crossing the Mikuni/Tanigawa range gives heavy, wet, dense snow; no source: [E].

---

## B. French Alps

### B1. Rain–snow limit and 0 °C isotherm (Météo-France)

- Météo-France: the rain/snow limit (limite pluie-neige) is "the theoretical altitude where there are as many flakes as raindrops" and differs from the 0 °C isotherm; snow crystals need several hundred metres below iso0 to melt, so the limit lies below iso0; "snow is often expected 200 to 400 m below the 0 °C isotherm". VERIFIED (partial read of page; later 9,593 characters unread), Météo-France, "La limite pluie-neige", https://meteofrance.com/actualites-et-dossiers-0/la-limite-pluie-neige.
- Search summary of Météo-France/other pages also reports: snow holds 50–200 m above the limit; snow can fall up to ~800 m below iso0 with intense precipitation/isothermal layers; the limit varies across massifs (west–east gradient). VERIFIED-snippet, attribution to Météo-France is partly uncertain (the 300 m figure was attributed to another source in the summary). Isothermie reference: MeteoSwiss, "Isothermie ou le parcours d'un flocon de neige" (https://www.meteosuisse.admin.ch/dam/jcr:304a8b74-4f3e-4d03-a624-8028bec30eff/isothermie-ou-le-parcours-dun-flocon-de-neige.pdf), VERIFIED-snippet only, not read.
- The user's "LPN ≈ iso0 − 300 m" is within the 200–400 m range: use 300 m as central, with 200–400 m as the uncertainty band, extended to 0–800 m for intense precipitation (`snow_level_range`).

### B2. Flow regimes and who wins

Regime names (NW "régime de nord-ouest", W/SW Atlantic fronts, "retour d'est", Mediterranean, foehn) are standard French Alpine forecasting vocabulary [unverified — recalled; opensnow.com "Alps storm types" page seen in search results but not read: https://opensnow.com/news/post/alps-storm-types-an-introduction, VERIFIED-snippet title only].

| Regime | Mechanism | Winners | Losers/notes | Source status |
|---|---|---|---|---|
| NW/N ("nord-ouest") | Moist, cool maritime air meets northern rim nearly perpendicular; stau (barrage) effect; MeteoSwiss: NW flow with air almost perpendicular to the Alps gives the highest totals on the northern slopes | Chablais, Haut-Giffre, Mont-Blanc, Aravis, Beaufortain, Haute-Tarentaise | Inner valleys drier; Southern Alps shadowed | stau principle VERIFIED-snippet (MeteoSwiss); French massif ranking [E] |
| W/SW Atlantic fronts | Mild, high iso0, high rain–snow line; first barrier pre-Alps | Belledonne, Chartreuse, Vercors, western Vanoise/Beaufortain | Valley resorts get rain; Val Thorens/Tignes high stay snow | [E]/recalled |
| "Retour d'est" (and Lombarde) | A low between the Balearics and Corsica/Sardinia (ideal placement) pushes moisture up the Po Plain/Gulf of Genoa; upslope on the Italian side, spills across the border | Haute-Maurienne (east of Bonneval), Haute-Tarentaise (Val d'Isère/Le Fornet), border massifs; up to 2–3 m in exceptional events; 1–3 per winter; effect decays away from the border; April 2025 event 1.5 m in Haute-Maurienne | Western massifs get little | VERIFIED-snippet (skipass.com and meteo-paris.com explainers, [blog/agency]); French "Lombarde" as Queyras/Ubaye/Mercantour usage [unverified — recalled] |
| Southern/Mediterranean | Genoa/Gulf lows with S–SE flow | Southern Alps (Queyras, Serre Chevalier, Haute-Ubaye, Mercantour/Isola) | Often warm/high LPN; foehn effects north | [unverified — recalled] |
| Foehn (S) | S flow descends on the lee, warms and dries; strongest on northern valleys and Mont-Blanc/Chablais side with S winds | none for snow; snow-eating | Valley warming, melts, sublimation | [unverified — recalled] |
| Anticyclonic inversion | Cold pool in valleys, warm at altitude, clear skies | High resorts in sun; mid-altitude cold | No fresh snow; spring sun-crust | [unverified — recalled] |

### B3. Inner-alpine dryness and density

- Dry inner-alpine valleys (Valais, Engadin; "relatively dry especially in winter" — Isotta et al. 2014; Crespi et al. 2018, cited by Brugnara et al.) VERIFIED-snippet. The same logic applies to the Vanoise/Tarentaise/Maurienne interior [E]: after the first rise the air has less moisture left (OpenSnow explainer, VERIFIED-snippet).
- Densities: colder continental interior = lighter; maritime pre-Alps = denser. No sourced numbers: [E]. Use T850/T700 at snowfall time (e.g., T700 ≤ −10 °C light, ≥ −4 °C dense) as a proxy; thresholds [E].

### B4. Data/reanalysis references

- SAFRAN/S2M: Vernay et al. (2022), "The S2M meteorological and snow cover reanalysis over the French mountainous areas: description and evaluation (1958–2021)", Earth Syst. Sci. Data 14, 1707–1733, https://doi.org/10.5194/essd-14-1707-2022. VERIFIED-snippet (search summary); covers Alps, Pyrenees, Corsica, massif × 300 m elevation × aspect structure is [unverified — recalled, which fits the powder-atlas "band × aspect" design]; evaluated against 665 independent snow-depth stations.
- Durand et al. (2009) SAFRAN-Crocus-MEPRA description (J. Appl. Meteorol. Climatol. 48, 429–449) [unverified — recalled]; Frei & Schär (1998), "A precipitation climatology of the Alps from high-resolution rain-gauge observations", Int. J. Climatol. 18, 873–900 [unverified — recalled; search confirmed it exists as a citation only]; Isotta et al. (2014), "The climate of daily precipitation in the Alps: development and analysis of a high-resolution grid dataset from pan-Alpine rain-gauge data", Int. J. Climatol. 34, 1657–1675 [unverified — recalled].
- Recommended use: use S2M (open on AERIS) to build per-massif/elevation/aspect climatologies and to calibrate rain-snow and SLR; extract massif membership from the S2M massif polygons rather than guessing (below).

### B5. Resort ↔ Météo-France massif (S2M massif names)

Massif assignment is [E] for every row and must be replaced with a point-in-polygon lookup against the S2M massif shapes (resort coordinates → massif number).

| Resort | Massif (guess) | Regime sensitivity |
|---|---|---|
| Avoriaz | Chablais | NW/W strong; foehn-exposed [E] |
| Flaine | Haut-Giffre (Aravis edge) | NW strong [E] |
| Chamonix | Mont-Blanc | NW/N strong; foehn [E] |
| Val d'Isère, Tignes | Haute-Tarentaise | NW good; retour d'est best; sheltered from W [E] |
| La Rosière | Haute-Tarentaise (Petit-St-Bernard side) | retour d'est/E–SE; NW [E] |
| Sainte-Foy | Haute-Tarentaise | NW/W; E return secondary [E] |
| Les Arcs, La Plagne | Haute-Tarentaise/Beaufortain edge | W–NW [E] |
| Méribel, Courchevel, Val Thorens | Vanoise | W–NW, high resorts stay snow in warm fronts (Val Thorens) [E] |
| Alpe d'Huez, Les Deux Alpes | Grandes-Rousses/Oisans | W–SW and southern events [E] |
| La Grave | Oisans/Pelvoux | W–SW/S; exposed [E] |
| Serre Chevalier | Briançonnais/Thabor–Cerces area | S–SE (Mediterranean), E return [E] |

---

## C. Utah benchmark (Alta/Snowbird)

- Great Salt Lake-effect (GSLE): frequency maximum in fall and spring, minimum in January when the lake is coldest; interannual variability more tied to large-scale circulation than lake area; lake−700 hPa ΔT commonly 16 °C but observed 12.4 °C in winter; probability rises with RH850–700; 700 hPa W–NW (290–360°) flow most favourable. VERIFIED, Alcott et al. (2012) (full citation in A2).
- "Greatest Snow on Earth", cold-air-outbreak NW-flow and Little Cottonwood Canyon orographic enhancement are the subject of Steenburgh (2014), *Secrets of the Greatest Snow on Earth*, Utah State University Press (cited in Steenburgh & Nakai 2020 — VERIFIED as a reference; book contents not read). "Right-side-up" storms (temperature falling with time, so density increases to light at the end) as a Wasatch phenomenon: [unverified — recalled; Steenburgh popular descriptions].
- Utah features for the benchmark: `gsle_flag` = ΔT(lake−T700) − seasonal threshold(month) ≥ 0 and RH850–700 ≥ 55–90%, W–NW 700 hPa flow (parameters from Alcott et al., read), `nw_flow_utah` = 700 hPa wind 270–340°, speed ≥ 10 m/s [E]. Alta SLR typical ~ 12–15:1 [E], not sourced.

---

## D. Orographic enhancement not resolved by coarse models

- **Coarse-model under-prediction factors**: no sourced numbers found. Qualitatively, global models at 9–25 km smooth terrain: valley/ridge resort elevations are under-represented, mountain precipitation underestimated, and the ridge/windward enhancement and the rain–shadow contrast are lost. Quantitative factors must be fit locally from stations (AMeDAS in Japan; S2M/Crocus or stations in France); treat any universal factor as [E].
- **Linear orographic precipitation (LOP) model**: Smith & Barstad (2004), "A linear theory of orographic precipitation", J. Atmos. Sci. 61(12), 1377–1391, https://doi.org/10.1175/1520-0469(2004)061<1377:ALTOOP>2.0.CO;2. VERIFIED-snippet (catalogue record; abstract mentions airflow dynamics, condensed water advection and downslope evaporation). Requires DEM, wind, N_m, lapse rates, time constants: heavy for point queries but feasible in a backend precompute per massif.
- **Cheaper approaches** (all [unverified — recalled] in terms of literature): precip–elevation gradients per massif and direction sector from S2M; PRISM-style climatological ratios (station-to-grid-cell precipitation ratio by wind-direction class); quantile mapping of forecast QPF against station data. Design recommendation: apply ratios by regime (e.g., NW-flow vs retour d'est) because Alpine enhancement is flow-dependent (B2), not elevation-only.
- **Open high-res models**:
  - France: AROME. Open-data GRIB at 0.025° and 0.01° (≈1.5 km "HD") under the Licence Ouverte on data.gouv.fr and AWS registry; Open-Meteo exposes AROME France HD with ~1.5 day forecast length and a stated limitation that upper levels above ~100 m are not available (VERIFIED-snippet: https://data.gouv.fr/en/datasets/donnees-du-modele-atmospherique-arome-a-aire-limitee-a-haute-resolution, https://registry.opendata.aws/meteo-france-models/, https://open-meteo.com/en/docs/meteofrance-api). The Shom catalogue lists AROME mainland France as 1.3 km — label differences are nominal vs grid spacing. Profile-based indices for AROME will need the raw GRIB pressure-level files, not the Open-Meteo HD feed.
  - Japan: MSM 5 km (817 × 661 grid, 78 h from 00/12 UTC and 39 h from the other six runs per 2024–2026 outlines; 8 runs/day) and LFM 2 km (1581 × 1301, boundary from MSM, 10–18 h forecasts), per JMA NWP specifications. VERIFIED-snippet (search summary of https://www.jma.go.jp/jma/jma-eng/jma-center/nwp/outline2026-nwp/pdf/outline2026_03.pdf and the specifications PDFs). Versions disagree on vertical levels (58/76/96) and forecast lengths; re-read when implementing. Public availability through a key-less API (e.g., Open-Meteo JMA MSM) is [unverified — recalled].
- **SST availability**: open global SST products exist (NOAA OISST, GHRSST MUR; JMA MGDSST) [unverified — recalled]; Open-Meteo marine API provides SST [unverified — recalled]. For Hokkaido/Tohoku use a nearest upstream-sea-point SST (NW of the resort at ~150–400 km) not the coast point.

---

## E. Computable features

All scores are 0–1 using `ramp(x, a→b)` = clip((x − a)/(b − a), 0, 1) (a may be > b for decreasing variables). Parameters shown with their source tag. Inputs: surface variables, pressure-level T, RH, u/v, Z at 925/850/700/600/500 hPa, freezing level, CAPE, SST.

### E1. `cold_outbreak_strength` — see A5. Midpoints from JMA (VERIFIED, [blog/agency]); ramp ends [E].

### E2. `sea_effect_index` (Japan Sea side; Hokkaido, Tohoku, Hokuriku)

```
dT850 = SST_upwind − T850        # gate: ≥ 13 K [unverified — recalled, Great Lakes criterion]; in practice always met in Dec–Feb
sector = angular_ramp(dir850, favourable_sector_resort)   # sector table E5 [E]
speed  = ramp(ws850, 5 -> 15)          # [E]
moist  = ramp(mean RH 850–700, 60 -> 90)   # 55–90% from Alcott et al. (GSLE) [VERIFIED-analogue]; Japan values [E]
invers = 1 − ramp(inversion proxy, 0 -> 1)  # inversion proxy: θ(700) − θ(850) stability; strong stability caps convection depth [E]
sea_effect_index = gate(dT850≥13) * cold_outbreak_strength * sector * (0.5+0.5*speed) * moist * invers
```
Notes: JMA Fukuoka states higher SST gives more cloud for the same T aloft (VERIFIED, [blog/agency]); include `+0.1 * ramp(SST − 10 °C, 0 → 6 K)` as an SST bonus [E]. CAPE can be used as a convective-depth proxy (JPCZ/L-mode deep) [E].

### E3. `satoyuki_yamayuki` (where snow lands)

```
bl_speed = mean wind 950–800 hPa  (use 925, 850 and 700 levels; interpolate)
yama_score = ramp(bl_speed, 8 -> 16)        # anchors from Veals bins 8.8 and 16.4 m/s [VERIFIED bins; mapping E]
sato_score = 1 − yama_score
Fr_perp = U_perp / (N*h)
```
Output labels: "coastal/lowland-favoured" (sato) vs "mountain-favoured" (yama). Ask the UI to show the band-specific result rather than a binary label.

### E4. `jpcz_flag` (proxy, multi-point)

JPCZ cannot be seen at a single point. Proposal: query 3–4 upstream points (e.g., west Sea of Japan ~37.5N 132E, northern Korea coast ~40N 129E, off Hokuriku ~38N 136E [E]) and flag when (a) 850 hPa wind at the Korea-side point is NW–N (≈300–360°) and ≥ 10 m/s, (b) wind direction difference between the western and eastern points ≥ 40°, indicating convergence, (c) T850 at the sea ≤ −8 °C, (d) SST − T850 large. All thresholds [E]. Landing longitude 133–139°E sourced (VERIFIED); within it, map flag to Hokuriku/Niigata resorts (Myoko/Arai/Nozawa/Madarao/Hakuba) by landing longitude ≈ projection of the 850-hPa streamline [E]. Better route: use JMA MSM/LFM or ECMWF low-level convergence directly if available.

### E5. `nangan_flag` (south-coast low, Pacific side Honshu)

`T850 ≤ 0 to −3 °C` (JMA, VERIFIED, [blog/agency]) AND low pressure centre south of Honshu (MSLP minimum south of 35N, from a multi-point query) AND northerly low-level wind on the north side AND precipitation > threshold. Output as `wet_snow_risk` for Kagura/Appi/Zao/Geto and `rain` for lowlands. Parameters [E].

### E6. `nw_flow_index` — Northern Alps

```
dir_ok = angular_ramp(dir700, 290 -> 350, plateau 300–340)   [E]
speed  = ramp(ws700, 8 -> 20)                                 [E]
moist  = ramp(RH700, 70 -> 95) and ramp(RH850, 70 -> 95)      [E]
T_ok   = ramp(-T700 - 5, ...)                                  [E; use iso0 below ~1500 m]
nw_flow_index = dir_ok * speed * moist * T_ok
```
Applies to Chablais, Mont-Blanc, Aravis, Beaufortain, Haute-Tarentaise windward.

### E7. `retour_dest_index`

```
dir = angular_ramp(dir700, 60 -> 150, plateau 80–130)   # E–SE [E]; 850-hPa direction similar
spd = ramp(ws700, 8 -> 18)                                # [E]
moist = ramp(RH700, 75 -> 95)                              # [E]
upstream = low between Balearics and Corsica/Sardinia: MSLP minimum in box 38–42N, 3–10E [VERIFIED-snippet, blog/agency], depth threshold [E]
position = border-proximity weight of resort (Haute-Maurienne, Val d'Isère/Le Fornet, Tignes, Montgenèvre, Queyras = high) [VERIFIED-snippet ordering, weights E]
retour_dest_index = dir * spd * moist * upstream * position
```
Frequency 1–3 per winter (VERIFIED-snippet) as a sanity bound for backtests; if the index is firing weekly it is mis-tuned.

### E8. `foehn_flag`

Strong S–SW flow ≥ 15 m/s [E] at 700 hPa (dir 160–230°), RH700 < 60% [E], rising T850 ≥ 5 K per 12 h [E], plus MSLP gradient across the Alps (south minus north) as a physical definition used by Swiss/Austrian services [unverified — recalled; not searched]. Used as a negative modifier on valley resorts (snow-eating) and for wind caution.

### E9. `rain_snow_line`

```
wetbulb Tw(p) = f(T, RH, p)  (Stull 2011 approximation) [unverified — recalled; use explicit psychrometric solver in code]
z_tw0 = lowest height where Tw = 0 °C (interpolating Z on levels) — the "wet-bulb zero height"
LPN ≈ z_iso0 − 300 m (range −200…−400 m)       [Météo-France, VERIFIED partial]
LPN_isothermal = z_iso0 − (0 … 800) m          [VERIFIED-snippet]
snow_hold = LPN + (50 … 200) m                  [VERIFIED-snippet]
```
Recommended default: snow level = z(Tw = +1 °C) cross-checked against z_iso0 − 300 m; pick the lower and report ±150 m [E]. For Japan sea-effect with surface temperatures near 0 °C and mild coasts (Nagaoka), snow level is lower than iso0 − 300 m because of melting/sublimation cooling (diabatic cooling, VERIFIED, Steenburgh & Nakai 2020; no number).

### E10. Per-resort tables

Legend: S = sourced, E = expert guess to validate. Sectors are compass directions of the wind (from) at 850 hPa for Japan, 700 hPa for France unless noted. The few sourced inputs are the ones tied to a cited mechanism; the sectors themselves are expert guesses to validate against station data. Sector widths are ±~30° around the quoted range.

**Japan**

| Resort | Region | Fav. sector 850 hPa | Rain exposure | SLR (guess) | Terrain aspect | Sea/SST relevance |
|---|---|---|---|---|---|---|
| Niseko | W Hokkaido | NW–W 270–330 (E) | low–moderate, spring/warm sector (E) | 12–18:1 (E) | N/NE (E) | Sea of Japan west; Kutchan 1,062 cm (S) |
| Rusutsu | W Hokkaido inland | W–NW 270–320 (E) | low (E) | 12–18:1 (E) | various (E) | Sea of Japan (S for climate) |
| Kiroro | W Hokkaido | NW–N 290–360 (E) | low (E) | 12–18:1 (E) | various (E) | Ishikari Bay/Sea of Japan |
| Furano | central Hokkaido | NW 290–330, strong wind (E) | very low (E) | 15–20:1 (E) | various (E) | far; inland decline (S qualitative) |
| Tomamu | central Hokkaido | W–NW 270–330 (E) | very low (E) | 15–20:1 (E) | various (E) | far (E) |
| Asahidake | Daisetsuzan | NW–N 300–360 (E) | very low (E) | 15–20:1 (E) | various (E) | far (E) |
| Kamui Ski Links | Asahikawa | W–NW 270–330 (E) | very low (E) | 15–20:1 (E) | various (E) | far (E) |
| Hakkoda | N Tohoku | NW–W 280–340 (E) | low (E) | 10–16:1 (E) | various (E) | Sukayu 1,764 cm/yr (S) |
| Appi Kogen | Tohoku inland | W–NW 270–330 (E) | low–moderate (E) | 10–16:1 (E) | various (E) | far (E) |
| Zao Onsen | Yamagata | W–NW 270–330 (E) | moderate (E) | 8–14:1 (E) | various (E) | far; rime/juhyo (S qualitative) |
| Geto Kogen | Iwate | W–NW (E) | moderate (E) | 8–14:1 (E) | various (E) | far (E) |
| Myoko | Niigata | W–NW 270–320 (E) | moderate in mid-winter (E) | 8–14:1 (E) | various (E) | Joetsu 635 cm/yr (S) |
| Lotte Arai | Niigata | W–NW 270–320 (E) | moderate (E) | 8–14:1 (E) | various (E) | as Myoko (E) |
| Nozawa Onsen | Nagano | NW–N 290–350 (E) | moderate (E) | 8–14:1 (E) | various (E) | far (E) |
| Madarao | Nagano | NW–N (E) | moderate (E) | 8–14:1 (E) | various (E) | far (E) |
| Hakuba | Nagano | NW–N, W–NW 280–340 (E; partial Alps shadowing E) | moderate (E) | 8–14:1 (E) | various (E) | far; JPCZ landing relevance (E) |
| Shiga Kogen | Nagano | NW–N (E) | low–moderate (E) | 10–16:1 (E) | various (E) | far (E) |
| Kagura | Niigata–Gunma | NW–N 300–350 (E) | moderate; wet snow (E) | 6–10:1 (E) | various (E) | far (E) |

**France**

| Resort | Fav. sector 700 hPa | Regime wins | Rain/LPN exposure | SLR (guess) | SST relevance |
|---|---|---|---|---|---|
| Chamonix | NW–N 300–360 (E) | NW, foehn-exposed | moderate valley rain (E) | 10–14:1 (E) | none |
| Avoriaz | NW–W 280–340 (E) | NW, W | high on W fronts (E) | 10–14:1 (E) | none |
| Flaine | NW–W (E) | NW | moderate (E) | 10–14:1 (E) | none |
| Val d'Isère | N–NW (E); E–SE 60–150 for retour d'est (E; VERIFIED-snippet for region) | retour d'est, NW | lower (inner valley, cold) (E) | 12–16:1 (E) | none |
| Tignes | same as Val d'Isère (E) | retour d'est, NW | low (high base) (E) | 12–16:1 (E) | none |
| Val Thorens | W–NW 270–330 (E) | W/NW | low (highest base) (E) | 12–16:1 (E) | none |
| Méribel, Courchevel | W–NW 270–330 (E) | W, NW | moderate (E) | 10–14:1 (E) | none |
| Les Arcs, La Plagne | W–NW 270–330 (E) | W, NW | moderate (E) | 10–14:1 (E) | none |
| La Rosière | E–SE (retour d'est), NW (E) | E return | moderate (E) | 10–14:1 (E) | none |
| Sainte-Foy | NW–W; E return secondary (E) | NW | moderate (E) | 10–14:1 (E) | none |
| Alpe d'Huez | SW–W 230–290 (E) | W, S | moderate–high (E) | 10–14:1 (E) | none |
| Les Deux Alpes | SW–W 230–290 (E) | W, S | moderate (glacier high) (E) | 10–14:1 (E) | none |
| La Grave | W–SW–S (E) | W, S | moderate (E) | 10–14:1 (E) | none |
| Serre Chevalier | S–SE–E 90–180 (E) | Mediterranean, E return | high on warm S events (E) | 10–14:1 (E) | Mediterranean moisture (E) |

---

## F. Plain-English "why" templates (2–3 sentences)

Each template is filled only if the corresponding feature crossed its threshold. Placeholders in braces.

1. **Sea-effect (Japan, yamayuki/strong flow)**: "A cold outbreak is pulling {T850} °C air across the warm Sea of Japan, which loads the air with moisture and builds deep snow clouds. A {dir}° wind of {ws} m/s is carrying that cloud over {resort}'s ridge, so snow falls on the mountain, not just on the coast. Expect {snow} cm with light-to-medium density at upper elevations."
2. **Sea-effect (weak flow, satoyuki)**: "Cold air is over the sea but the wind is light, so snow tends to fall near the coast and in the lowlands. {resort} sits inland/high and may see less than the coast, with the best snow on the windward {aspect} slopes."
3. **JPCZ**: "A convergence line of cold air streams off the Korean mountains and lands on the Japanese coast near {longitude}°E, producing a narrow, intense snow band. {resort} is on or near that line, so snowfall can be heavy but locally variable and sometimes wet."
4. **South-coast low (nangan teikiatsu)**: "A low is tracking along Japan's south coast, bringing moist air up over the mountains. The air is warmer than a winter-monsoon storm, so the snow is heavy and wet and the rain line is close; {resort} may see rain below {snow_level} m."
5. **Rain / warm sector (Honshu)**: "Warm southerly air is pushing the 850-hPa temperature up to {T850} °C, above the usual snow limit, so rain is likely below about {snow_level} m. Powder is unlikely until colder air arrives {time}."
6. **Rime (juhyo)**: "Cloud at {T} °C with a steady {dir}° wind of {ws} m/s is freezing onto the trees on the ridge. This builds thick rime, with limited visibility and strong wind at the top; lower runs are more sheltered."
7. **NW flow (French Alps)**: "A cool, moist north-westerly flow is hitting the northern Alps head-on, so snow piles up on the first big ridges. {resort} is on the favoured side with {amount} cm expected; the dry inner valleys may get much less."
8. **Retour d'est**: "A low over the western Mediterranean is pushing moist air from the east against the Italian border ranges, and some of it spills over. {resort}, near the border, can get {amount} cm while resorts further west get little; this setup typically occurs only 1–3 times a winter."
9. **Atlantic front / high rain-snow line**: "A mild Atlantic front is bringing the 0 °C line up to about {iso0} m, so the rain-snow limit is near {lpn} m. Higher terrain such as {upper} should stay snow, but lower runs are wet."
10. **Foehn**: "A strong southerly wind is flowing over the Alps and warming and drying as it descends, so valleys on the north side can lose snow quickly. Expect gusty, mild conditions at {resort} and poor snow quality at low elevation."
11. **Inversion/anticyclone**: "High pressure is keeping the valley cold and the upper slopes warm and clear, so there's no fresh snow. The best conditions are on the shaded upper slopes."
12. **Utah lake-effect**: "Cold north-westerly flow over the Great Salt Lake is adding moisture before it climbs the Wasatch, so snow rates at {resort} exceed what the forecast model's grid cell shows."

---

## 8. References

All accessed 2026-11-30. Tags as in section 0.

1. Steenburgh, W. J., & Nakai, S. (2020). Perspectives on sea- and lake-effect precipitation from Japan's "Gosetsu Chitai". Bull. Amer. Meteor. Soc. 101(1), E58–E75. https://doi.org/10.1175/BAMS-D-18-0335.1 — PDF https://par.nsf.gov/servlets/purl/10196266. VERIFIED (read).
2. Alcott, T. I., Steenburgh, W. J., & Laird, N. F. (2012). Great Salt Lake–effect precipitation: observed frequency, characteristics, and associated environmental factors. Wea. Forecasting 27, 954–971. https://www.inscc.utah.edu/~krueger/5230/GSLE.pdf. VERIFIED (abstract and forecast-implication sections read).
3. Watanabe, T. (2024-12-03). 雪に関する情報と九州の降雪特性〜報道機関向け (briefing slides), 福岡管区気象台 予報課. https://www.data.jma.go.jp/fukuoka/gyomu/file/20241203_yuki-jyoho.pdf. VERIFIED (text extracted). [blog/agency] — agency briefing, not a peer-reviewed or formal JMA guideline document; Kyushu focus.
4. Météo-France. La limite pluie-neige. https://meteofrance.com/actualites-et-dossiers-0/la-limite-pluie-neige. VERIFIED (first 100,000 of 109,593 chars read; the "200–400 m" statement is explicitly a rule of thumb).
5. Smith, R. B., & Barstad, I. (2004). A linear theory of orographic precipitation. J. Atmos. Sci. 61(12), 1377–1391. https://doi.org/10.1175/1520-0469(2004)061<1377:ALTOOP>2.0.CO;2. VERIFIED-snippet.
6. Vernay, M., et al. (2022). The S2M meteorological and snow cover reanalysis over the French mountainous areas: description and evaluation (1958–2021). Earth Syst. Sci. Data 14, 1707–1733. https://doi.org/10.5194/essd-14-1707-2022. VERIFIED-snippet.
7. Veals, P. G., Steenburgh, W. J., Nakai, S., & Yamaguchi, S. (2020). Intrastorm variability of the inland and orographic enhancement of a sea-effect snowstorm in the Hokuriku region of Japan. Mon. Wea. Rev. 148. https://doi.org/10.1175/MWR-D-19-0390.1. VERIFIED-snippet.
8. Veals, P. G., Steenburgh, W. J., & Yamaguchi, S. (2019). Factors affecting the inland and orographic enhancement of sea-effect snowfall in the Hokuriku region of Japan. [unverified — recalled: Mon. Wea. Rev. 147]. Cited as source in ref 1 (VERIFIED as a citation; abstract VERIFIED-snippet at https://ams.confex.com/ams/18Mountain/webprogram/Paper345909.html).
9. JMA. Outline of the operational numerical weather prediction at JMA (2026 ed.) and MSM/LFM specification sheets. https://www.jma.go.jp/jma/jma-eng/jma-center/nwp/outline2026-nwp/pdf/outline2026_03.pdf; https://www.jma.go.jp/jma/jma-eng/jma-center/nwp/specifications/specifications_LFM.pdf; …/specifications_MSM.pdf. VERIFIED-snippet.
10. Météo-France AROME open data: https://data.gouv.fr/en/datasets/donnees-du-modele-atmospherique-arome-a-aire-limitee-a-haute-resolution; https://registry.opendata.aws/meteo-france-models/; Open-Meteo Météo-France API https://open-meteo.com/en/docs/meteofrance-api. VERIFIED-snippet.
11. Skipass.com, "Tuto-météo : le retour d'Est". https://www.skipass.com/news/200482-tuto-meteo-le-retour-d-est.html — first 100,000 of 313,888 chars read; only intro content parsed: 1–3 events/winter. Mechanism details (low between Balearics and Corsica/Sardinia; Haute-Maurienne east of Bonneval, Haute-Tarentaise) come from search summaries of skipass.com and meteo-paris.com (https://www.meteo-paris.com/actualites/retour-d-est-exceptionnel-ce-17-avril-1-50-metre-de-neige-dans-les-alpes) — [blog/agency]-type, VERIFIED-snippet.
12. MeteoSwiss, "Northern orographic effect". https://www.meteoswiss.admin.ch/weather/weather-and-climate-from-a-to-z/northern-orographic-effect.html. VERIFIED-snippet. MeteoSwiss isothermie: see B1.
13. Brugnara, Y., et al. (inner-alpine dry valleys citing Isotta et al. 2014; Crespi et al. 2018), https://air.unimi.it/bitstream/2434/698510/6/Brugnara_et_al_IJC.pdf. VERIFIED-snippet.
14. Steenburgh, W. J. (2014). Secrets of the Greatest Snow on Earth. Utah State University Press. VERIFIED only as a citation in ref 1.
15. Niziol, T. A., Snyder, W. R., & Waldstreicher, J. S. (1995). Winter weather forecasting throughout the eastern United States. Part IV: Lake effect snow. Wea. Forecasting 10, 61–77. [unverified — recalled]. Holroyd, E. W. (1971), Lake-effect cloud bands as seen from weather satellites, J. Atmos. Sci. 28, 1165–1170. [unverified — recalled].
16. Frei & Schär (1998); Isotta et al. (2014); Durand et al. (2009) — see B4. All [unverified — recalled].
17. Magono, C., et al. (1966), satoyuki/yamayuki conceptual models — cited as a reference in ref 1; full citation [unverified — recalled].
18. MLIT/JNTO juhyo summaries (https://www.mlit.go.jp/tagengo-db/common/001559194.pdf, https://www.gov-online.go.jp/eng/publicity/book/hlj/html/202401/202401_02_en.html) — VERIFIED-snippet only.
19. JMA, 気候変動, 他: https://www.data.jma.go.jp/cpd/j_climate/hokuriku/other_heavy_snow.html and https://www.metsoc.jp/tenki/pdf/2023/2023_02_0003.pdf — surfaced in searches, NOT read; candidates for the missing Hokuriku/Japanese-literature thresholds (satoyuki/yamayuki synoptic signatures; −36 °C at 500 hPa).

---

## 9. Open questions and weak spots

1. **Source for "500 hPa ≤ −36 °C = major snowfall"**: not found. Read the JMA Hokuriku page and the Tenki 2023 PDF (ref 19), and J-STAGE searches (SOLA, JMSJ, Seppyo) for 里雪/山雪 forecast guidance with 500 hPa/850 hPa thresholds.
2. **Hokkaido-specific forecast guidance** (JMA Sapporo): none read; JMA Fukuoka's Kyushu-based numbers may be too warm or too cold for Hokkaido. Seek JMA Sapporo "降雪の目安" pages.
3. **JPCZ detection from open NWP**: need a quantitative convergence criterion. Test candidate multi-point recipes in a backtest vs JMA Himawari imagery and AMeDAS.
4. **Satoyuki/yamayuki thresholds**: the direction/speed dependence is VERIFIED qualitatively; numeric cut-offs [E]. Read Veals et al. (2019/2020) full text.
5. **Resort sectors, SLR, rain exposure (both tables)**: all [E]. Calibrate with 5+ winters of AMeDAS (Japan) / S2M (France) vs reanalysis (ERA5 or JRA-3Q) wind direction.
6. **Massif membership** of every French resort: use S2M shape-files.
7. **Retour d'est**: need an official Météo-France or CNRM description (the sources here are blogs/forecast sites) and verify the resort ordering and the "Lombarde" terminology. Also test the 1–3 events/winter frequency against ERA5.
8. **Foehn thresholds**: no source; consider Météo-France/Météo-Suisse foehn definitions and MSLP gradient criteria.
9. **Under-prediction factors of global models at mountain sites**: none quantified. Compile from verification literature (e.g., AROME vs ARPEGE vs ECMWF snow verification) or fit locally.
10. **Snow density/SLR**: no sourced regional values; use station density data (Japan: NIED Nagaoka; France: Météo-France/CEN density measurements) or Crocus fresh-snow density parameterisation (depends on T and wind, Vionnet et al. 2012 [unverified — recalled]).
11. **Wind closure and visibility** thresholds per resort: no sources; collect resort lift-operation rules.
12. **Open SST API**: confirm which key-less SST product has daily updates and usable resolution near Hokkaido/Honshu coasts.
13. **Pressure-level availability**: Open-Meteo AROME HD lacks upper levels above ~100 m (search summary); verify, and decide on ARPEGE/ICON/ECMWF for French profile indices.
14. **Veals et al. 2019 journal/volume** and Magono et al. 1966 citation details to confirm.
