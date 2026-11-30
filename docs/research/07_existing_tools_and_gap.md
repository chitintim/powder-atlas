# 07 - Existing tools, what they do well and badly, and where the gap is

Research date: 2026-11-30 (all "accessed" dates below are 2026-11-30).

## Evidence conventions

- `[V]` = VERIFIED: a page/search result about it was read on 2026-11-30. Note that our fetch tool returns a model-generated summary of a page, not raw HTML, so numeric details (prices, percentages) should be re-checked on the vendor page before being quoted publicly.
- `[V-snippet]` = verified only through a web-search result summary, because the page itself was not fetchable (HTTP 403 or no result).
- `[unverified - recalled]` = from prior knowledge; not read today.
- A few sites returned HTTP 403/404 to our fetcher: wepowder.com home page (403), OpenSnow `proprietary-snow-forecast-data` (404), skitourenguru.com (page body empty), whiterisk pricing pages (not covered). Treat those as gaps, not as absence of features.
- Several products (Meteoblue, Windy, yr.no, Bergfex, J2Ski, Powderchasers, Outdooractive, Mapy.cz, Slopes, Gaia, Snowheads, SnowJapan, 360niseko) could only be partially checked. They are labelled accordingly.

---

## 1. Summary and recommendations

1. **There is now a direct "powder quality" incumbent: OpenSnow Powder Quality** (announced 2026-02-26): a three-level (Excellent / Good / Okay), three-bars-per-day rating built from snow totals, overnight vs daytime snowfall, snow-to-liquid ratio (SLR), wind, temperature, recent snowfall and recent weather. It is paywalled (Base and Premium), proprietary, gives no formula, and its page does not name the regions covered. [V] https://support.opensnow.com/feature-guides/powder-quality and https://opensnow.com/news/post/new-powder-quality (accessed 2026-11-30). The project's pitch "not just totals" is therefore no longer unique; the differentiators must be openness, explanation, per-aspect and per-band output, and Alps + Japan focus.
2. A second, tiny-team newcomer, **Powder Chaser** (iOS, free, v2.x, no reviews yet), claims an ML "snow quality" 7-day forecast with base/mid/summit analysis, freeze-thaw and wind terms for 900-1040 resorts. Method undisclosed, closed source. [V] https://apps.apple.com/dk/app/powder-chaser/id6758333173. This confirms demand and that the idea is easy to copy at a shallow level.
3. **No tool found publicly combines** (a) a documented quality model, (b) per-aspect treatment (sun/crust history), (c) per-elevation-band output, (d) a "why" explanation, (e) terrain/3D ranking of runs, (f) official avalanche context, with (g) Japan AND French Alps coverage, (h) free and open source. Closest by feature set: OpenSnow (paid, no per-aspect quality), Skitourenguru/White Risk (terrain x bulletin, but risk not quality, Switzerland-centric), open hobby projects pow.fyi / PowderCast (free, open, North America only, totals-focused).
4. FATMAP's closure (shut down 2024-10-01) left an unfilled "3D terrain + freeride zones" hole; replacements (PeakVisor, onX, OpenSnow 3D, Outmap) are paid or partial. OpenSnow only added free slope angle + aspect overlays for 2026-27. [V] sources in section 3.
5. Open data is good enough for a credible v1: Open-Meteo gives ICON / ECMWF IFS+AIFS / GFS / JMA MSM+GSM / AROME / GeoSphere / MeteoSwiss etc. with hourly snowfall, snow depth and freezing-level height under a free non-commercial licence. [V] https://open-meteo.com/en/docs.
6. Official avalanche data: France (Meteo-France BRA, XML via API portal with authentication; archive on data.gouv.fr), Europe (EAWS CAAML v6 JSON/XML, e.g. avalanche.report), Switzerland (SLF, licensed), Japan (only regional volunteer/NPO bulletins: Niseko Avalanche Research Center, Japan Avalanche Network for Hakuba/Hokkaido; seasonal, text-based). [V-snippet] sources in section 3.
7. **Recommendation:** position as "the open, explainable powder-quality layer", not as another forecaster. Ship totals from open models with a documented, tunable SLR/density model, per band x aspect output and a "why" panel; link out to official bulletins rather than reinterpret them.
8. **Do not compete** on human forecaster narrative (OpenSnow Daily Snow, Powderguide PowderAlert, Snow-Forecast Japan roundups, Mountainwatch), proprietary ML downscaling (OpenSnow PEAKS 2.0, 3 km, claims 42-82 percent MSE improvements over standard models), resort-reported lifts/base (OnTheSnow, Bergfex, Skiinfo), or avalanche risk scoring (Skitourenguru / SLF).
9. Name: `powder-atlas` has no hits as a product, and npm/PyPI/GitHub names are free; powderatlas.com and powderatlas.app are registered (parked or unused); powder-atlas.com / powderatlas.org appear unregistered. Low collision risk; alternatives in section 5.
10. Biggest strategic risk: verification. Without observations (SNOTEL-like data doesn't exist for most of the Alps/Japan; OpenSnow uses resort reports) a quality model is untestable. Plan for a feedback loop (user reports, webcams, Powderguide-style reporter network) as early as v1.
11. Biggest honesty risk: any "score" that looks precise but is a heuristic. Display ranges/confidence and always the contributing factors.
12. Legal/licensing: Open-Meteo is CC BY 4.0 data but free tier is non-commercial only; OSM-based ski maps are ODbL; EAWS/Meteo-France terms must be checked per source (see doc 0x on data sources).

---

## 2. Terms used

- **SLR**: snow-to-liquid ratio (cm of snow per mm of water; ~10:1 average, 15-20:1 for cold dry powder, <8:1 wet).
- **Band**: elevation band (e.g. base/mid/summit, or 1500/2000/2500 m).
- **Aspect**: compass facing (N, NE ... or 8 sectors); matters for sun crust, wind loading and cold-smoke retention.

---

## 3. Tool-by-tool

### 3.1 OpenSnow (US company, global)

- **What it is**: forecasts + "Daily Snow" human posts for regional forecasters, snow reports, maps, webcams, alerts. [V] https://support.opensnow.com/subscription/free-vs-base-vs-premium-features (2026-11-30)
- **Tiers and pricing** [V, same page]:
  - Free: 15-day My Location forecast, StormNet + Super-Res Radar, 15-day snow summary, historical snow reports, snow report alerts, avalanche forecasts, webcams, satellite + terrain maps.
  - Base ($49.99/yr): + 10-day forecasts, Local "Daily Snow" experts, snow forecast alerts, 3D and offline maps, conditions summary.
  - Premium ($99.99/yr): + 11-15-day forecasts, Forecast Range (multi-model), global storm map, severe-weather alerts.
  - The App Store/support text also shows Powder Finder, PEAKS 2.0 and Powder Quality limited to Base + Premium. [V] https://opensnow.com/news/post/2026-2027-winter-release, https://support.opensnow.com/feature-guides/powder-quality
- **Paywall history**: user threads describe free content shrinking, a 2025 price jump (one user: from about $31 to $50), and mixed accuracy views ("NOAA free forecasts more accurate" in one review). We could NOT confirm a 2021 paywall date; the evidence only shows gradual tightening and 2025-26 plan changes. [V-snippet] https://www.firsttracksonline.com/boards/threads/open-snow-subscription-change-2025.15405/latest, https://www.skitalk.com/threads/open-snow-subscription-question.24812/ (accessed 2026-11-30). Older claim "paywall in 2021": [unverified - recalled].
- **Model (PEAKS)**: ML downscaling of standard models to 3 km; 38 dynamic + 7 static (topography, land-water mask) inputs; predicts precipitation, temperature, wind simultaneously; claimed improvement vs normal models (MSE): precip 42%, temp 82%, wind 72%. PEAKS 2.0 from 2025-12-05 covers North America, Europe, Japan, Australia, NZ, South America. [V] https://support.opensnow.com/feature-guides/peaks-model. Vendor numbers, not independently verified. Snow ratio: "proprietary algorithm" refining SLR and snow level. [V] https://support.opensnow.com/faq/how-do-you-make-your-forecasts
- **Snow quality**: Powder Quality score (see summary). Inputs listed, formula and weights not published; says it is "a guide, not an absolute", can stay Good/Excellent after snowfall ends if cold and calm, and "measures powder, not snow quality in general". Region coverage not stated. [V] https://support.opensnow.com/feature-guides/powder-quality. Also a separate Snow Ratio display ("higher ratio = lighter snow"). [V-snippet] https://support.opensnow.com/faq/how-to-read-snow-ratio
- **Powder Finder** (map comparing forecast/report/history across resorts): Base+Premium; forecast value is the midpoint of the range; history from resort-submitted 24 h reports (fallback to model estimates); base depth/season totals from resorts or modelled; "vs average" only for Western US via SNOTEL. [V] https://support.opensnow.com/feature-guides/powder-finder-maps. The 2026-11-26 post shows Utah/Idaho/Wyoming examples. [V] https://opensnow.com/news/post/new-powder-finder-map
- **Terrain / 3D / avalanche**: 3D and offline maps (Base); slope angle + slope aspect overlays new for 2026-27 and available on all plans; 41 map overlays; avalanche forecasts on free tier (mostly North American bulletins; Europe/Japan avalanche coverage not confirmed). [V] https://opensnow.com/news/post/2026-2027-winter-release. It positions itself as a FATMAP replacement. [V-snippet] https://chairlift.opensnow.com/news/post/best-fatmap-replacement-get-opensnow
- **Japan**: Daily Snow for Japan with a named forecaster covering central/northern Honshu and Hokkaido; PEAKS and 15-day forecasts extended to Japan. [V-snippet] https://www.freeskier.com/track-storms-in-japan-with-new-opensnow-feature, https://opensnow.com/dailysnow/japan/post/42365
- **Europe/French Alps**: PEAKS covers "Europe" (Alps not named); human Daily Snow for the Alps is [unverified - recalled] (a European Daily Snow existed in past seasons). Powder Quality coverage in Europe unknown.
- **Openness**: closed; no public API [unverified - recalled].
- **Explainability**: low (formula hidden), though the support pages do list input variables.
- **Complaints**: shrinking free tier, price, accuracy doubts vs free models, mobile/Android feature lag ("Android soon" on 2026-27 features). [V-snippet] as above.
- **Strength we shouldn't fight**: human local forecasters, PEAKS tuning, radar, webcams, brand trust.

### 3.2 Snow-Forecast.com (UK, global, ~3,300 resorts)

- **Offer**: 6-day forecast by period (night/AM/PM) at Top/Mid/Base elevation with snow cm, precipitation mm, temperature, wind, humidity, freezing level, "temperature by altitude" row, weather icons, snow map thumbnails. Free = 6-day by period; SnowPro = hourly + 16-day, ad-free; login for the 6-9-day snow map and favourites; email snow alerts. [V] https://www.snow-forecast.com/resorts/Niseko/6day/mid (Niseko mid 706 m, issued 2026-11-30, 20:00 local)
- **Method**: FAQ says raw data from US NWS (GFS), their own snowfall computation using lapse rate on a 1 km DEM, snow depth = precipitation x a snow:rain factor described as a "conservative" 8.0. This FAQ may be outdated (the product has changed since). [V] https://snow-forecast.com/pages/faq. A forum comment complains the site "usually follows GFS" which overstates totals vs ECMWF. [V-snippet] https://cz.snow-forecast.com/guestbook_comments
- **Quality**: no density/SLR output; the only descriptors are weather icons and "Snow History" day types (Bluebird Powder / Powder / Bluebird) computed from fresh snow + sun + wind. [V] same Niseko page. 
- **Aspect/3D/avalanche**: none seen. 
- **Japan**: yes, a large resort list plus weekly Japan "Whiteroom" roundups (human-written). Latest roundup visible dated 2026-03-26. [V-snippet] https://www.snow-forecast.com/whiteroom/japan-snow-news-260326
- **Openness**: closed.
- **Takeaway**: gold standard for "elevation-band table" UX that people already know; weak on quality and explanation. Our elevation-band rows can mimic its layout.

### 3.3 Meteoblue (CH)

- **Offer**: point meteograms, multi-model comparison ("Weather models comparison for Ski" pages showing uncertainty from model spread), snow amount/depth/temperature trend; paid "point+" (about 50 EUR/yr per the ad-blocker notice) for worldwide forecasts, ad-free 9 EUR/yr. [V] https://www.meteoblue.com/en/weather/outdoorsports/snow, [V-snippet] https://www.meteoblue.com/en/weather/forecast/multimodel/ski_norway_3139081
- **Quality/aspect/3D/avalanche**: not seen. "where2go"-style snow maps: [unverified - recalled].
- **Strength**: meteograms and ensemble-like spread display; good fit for confidence display ideas.

### 3.4 Windy.com (CZ)

- **Offer**: map-first multi-model viewer; "New Snow" layer works with up to 5 models in US and Europe and does not work with AROME; compare-forecast tool. [V-snippet] https://community.windy.com/topic/30361/windy-s-practical-features-for-embracing-winter. Users disagree on which model is best for snow at altitude (one says ECMWF "horrifically false" at altitude, ICON better). [V-snippet] https://community.windy.com/topic/26304/understanding-the-compare-forecast-feature-in-windy-com/58
- No snow quality, no per-aspect, no avalanche. Freemium (paid ad-free) [unverified - recalled]. 
- **Takeaway**: model-choice debate is real; our product should show per-model spread and let users see it.

### 3.5 yr.no (Norway, MET Norway)

- Free, no-key API (api.met.no) with ECMWF-based global forecasts; snow depth, not mountain-quality. [unverified - recalled; Open-Meteo lists MET Norway among models: [V] https://open-meteo.com/en/docs]. Not a ski product.

### 3.6 J2Ski (UK)

- UK-run ski forecasts and a forum "Snow Forecasts & Snow Reports"; says its own forecast covers at most 4 days, "excellent" for short range; users say ski-site forecasts overestimate snow and compare Bergfex (hourly numbers close) vs J2Ski vs local providers. [V-snippet] https://www.j2ski.com/ski-chat-forum/forums/show/0/29/snow-forecasts-snow-reports.page, threads 2015-2017 (old). Pro quick-guide to weather models exists. [V-snippet] https://www.j2ski.com/ski-chat-forum/posts/list/0/21462/quick-guide-weather-models-j2ski-pro.page
- No quality/aspect/3D. 

### 3.7 OnTheSnow / Skiinfo (resort-reported)

- Snow depth, 3-day snowfall, 3-day forecast, lifts open per resort, plus a "Japan" report page that shows only five resorts (Furano, Kiroro, Niseko United, Rusutsu, Hakuba Valley) despite claiming wider coverage. Source of numbers not stated. [V] https://www.onthesnow.com/japan/skireport. App has an AI assistant ("SkiGPT") and powder alerts. [V-snippet] https://apps.apple.com/us/app/-/id300412347
- No quality model, no aspect. Strength: operational resort data (lifts/runs open). Don't compete.

### 3.8 Bergfex (Austria)

- App/site "ski, snow and weather": daily snow depths, open lifts, 9-day Alps forecast, snow forecast maps, avalanche warning, 5,000+ webcams, high-res piste maps; Pro (about 9.99 USD/EUR per year per store listings) adds 6-hourly snow forecast, 7-day new-snow analysis, widgets, snow analysis maps, webcam archive, 3-day trial. [V-snippet] https://apps.apple.com/us/app/-/id744189889, https://www.bergfex.com/c/ski-app
- No quality/aspect/3D. Strongest Alps resort-data coverage (Austria-centred). Japan: [unverified - recalled] limited.

### 3.9 Powderchasers / PowderQuest / Powder Project

- **Powderchasers**: could not confirm as a product in today's searches; "Chase Powder" appears as an OpenSnow Daily Snow channel by a forecaster ("Powderchaser Steve"), behind OpenSnow's paywall. [V-snippet] https://opensnow.com/dailysnow/chase/post/42342. The independent Powderchasers.com email/forecast service is [unverified - recalled].
- **PowderQuest**: no results found today; unverified. 
- **Powder Project** (US, onX/Adventure Projects): free app of ski lines/routes, mostly US/Canada, crowd-sourced. [V-snippet] https://apps.apple.com/au/app/powder-project/id964351472. No forecasting.

### 3.10 wePowder (Europe) - the closest in spirit for the Alps

- **Offer**: "Snow forecast: next 6 days" on the homepage with snow-depth bands, numbered human-written "PowderAlert" posts, forum, and weblog; Pro gives 14-day snow and weather maps and 14-day per-resort forecasts; a free 7-day trial is mentioned in forum posts. No wePowder native app and no push "alert" product was confirmed; the "alert" is an editorial post. [V-snippet] https://wepowder.com/en, https://wepowder.com/en/forum/topic/225081 (home page itself returned 403 to our fetcher). Early press: described as a go-to European snow forecast source. [V-snippet] https://unofficialnetworks.com/2018/10/18/the-unofficial-go-to-source-for-european-snow-forecasts-wepowder-com/
- Alps focus; reminds users to check local bulletins and carry gear; no quality score or aspect output seen; no open data. Japan: no. Pricing amounts not verified. [V-snippet]
- **Why closest**: it is the one European site whose whole identity is "powder days", and it also leans on human reading of model data. **How we differ**: automatic, explainable, per band x aspect, open source, Japan included.

### 3.11 Powderguide (DE/CH/AT) - ConditionsReport, PowderAlarm, PG weather service

- **PowderAlarm**: human-written storm alerts for the Alps, forecast tooling (PG-ICON fresh-snow maps), snow-height prediction game; "PG Wetterservice" (weather service) with season updates. [V-snippet] https://powderguide.com/en/magazine/powderalarm/powderalert-5-2025-26-captain-there-it-blows, https://powderguide.com/en/magazine/news/pg-weather-service-season-start-and-renewals
- **ConditionsReport app** (developer PowderGuide UG): free iOS app; reports on snow depth, snow condition and avalanche situation from a network of selected reporters (freeriders, guides, locals), offline report creation with GPS and photos; Alpine region. [V] https://apps.apple.com/app/id1542996357
- **Takeaway**: the only structured, ground-truth-ish source for Alpine freeride snow quality; closed network, German-first. Don't replicate; consider deep-linking, or designing our own lightweight report form to validate the model.

### 3.12 Skitourenguru (CH) and Lawis / White Risk / SLF

- **Skitourenguru**: automatically rates avalanche risk for popular ski-tour routes (625 Swiss routes twice daily per one source), combining terrain with the bulletin; algorithm based on Graphical Reduction Method, with newer QRM / SLABS-style scoring (QRM combines avalanche terrain and snowpack); outputs green/orange/red. [V-snippet] https://www.bluewin.ch/en/news/skitourenguru-tool-helps-to-choose-safe-ski-touring-routes-li.3069477, https://arc.lib.montana.edu/snow-science/objects/ISSW2024_P12.2.pdf, https://powderguide.com/en/magazine/bergwissen/the-quantitative-reduction-method-qrm-getting-to-know-you-first. Home page content could not be read today (empty body), so pricing/coverage outside Switzerland [unverified - recalled: it also covers Austria, Italy, France, etc., with a paid tier]. 
- **Limits**: depends on the bulletin's danger level/problem; routes are pre-defined, not arbitrary terrain; risk, not snow quality; cannot be "powder".
- **SLF avalanche terrain maps** (CAT = classified avalanche terrain: release areas, remote-triggering areas, runouts; ATH = terrain hazard). Static (no current danger), ignore aspect and altitude zone and slopes steeper than 50 degrees; layers in White Risk TOUR (requires licence) and on map.geo.admin.ch. [V] https://slf.ch/en/news/new-maps-illuminate-avalanche-terrain (article dated 2018-12-21). Method: Harvey et al., ISSW 2018. [V-snippet] https://www.slf.ch/fileadmin/user_upload/WSL/Projekte/neue_karten_zeigen_lawinengelaende_99/Harvey_etal_AvalTerrainMaps_ISSW18_final.pdf
- **White Risk**: SLF's app/site; bulletin, wide-area snow maps (new snow, snow depth), station data, snow profiles, tour planning, 14-day trial, AvaBlog in DE/FR; pricing and licence not confirmed. [V] https://whiterisk.ch/en/conditions
- **Lawis** (Austria, Tyrol-origin): collaborative portal for avalanche data and observations (snow profiles etc.), built on institutional + participatory + open data. Data export/licence terms not confirmed. [V-snippet] https://cartography.univie.ac.at/lehre/hgex/media/2018-09-P18.2-ISSW-LAWIS.pdf
- **EAWS / CAAML v6**: European standard for bulletins in XML/JSON, e.g. avalanche.report publishes CAAML v6. [V-snippet] https://www.avalanches.org/about/, https://avalanche.report/bulletins/2026-02-21/2026-02-21_AT-02_en_CAAMLv6.xml
- Takeaway: avalanche terrain risk is a mature, safety-critical specialism with regulators and liability. We should consume bulletins (CAAML), show danger level/problem next to a zone, and never generate our own risk rating.

### 3.13 France: Meteo-France montagne, data-avalanche.org, Skipass.com

- **BRA (Bulletin d'estimation du risque d'avalanche)**: 36 massif bulletins (Alps, Corsica, Pyrenees) as XML via "DonneesPubliquesBRA" API requiring authentication (via the API portal); XML omits images/pictograms. Document dated 2023-10-26, so re-check the current portal. Archive of daily bulletins on data.gouv.fr. [V-snippet] https://donneespubliques.meteofrance.fr/client/document/descriptif_bulletinrisqueavalanche_formatxml_20231026_309.pdf, https://www.data.gouv.fr/datasets/archive-des-bulletins-avalanches/informations. Note: Meteo-France API keys conflict with the "no keys" brief; a static scraper/build step with a project-held key could still publish key-less static output - flag as an open question.
- **data-avalanche.org** (accident/observation database, Anena): not confirmed today; [unverified - recalled].
- **Skipass.com**: French ski portal with snow reports/forecasts; not checked today; [unverified - recalled].
- Meteoblue and Open-Meteo (AROME France) are the pragmatic French Alps model sources. [V] https://open-meteo.com/en/docs

### 3.14 Terrain / 3D / mapping tools

- **FATMAP**: 3D mapping app for ski touring/freeride; Strava announced closure on 2024-06-24 (about 20 months after acquisition) and shut it 2024-10-01; some 3D satellite features moved to Strava Premium. [V] https://techcrunch.com/2024/06/26/strava-to-shutter-3d-mapping-platform-fatmap-18-months-after-acquisition, https://alternativeto.net/news/2024/6/strava-to-shut-down-fatmap-by-oct-1st-and-integrates-key-features-into-premium-subscription. What users valued (3D terrain with high-res winter imagery for scouting lines; route planning; freeride zones/slope-aspect-gradient layers): PeakVisor's own article credits scouting and winter imagery [V] https://peakvisor.com/en/news/FATMAP-replacement.html; the slope/aspect/zone features and "it was loved" sentiment are [unverified - recalled] (vendor pages did not state them). PeakVisor calls FATMAP's 3D engine "distorted and laggy" (a competitor's opinion).
- **PeakVisor**: 3D, route slope angles, station snow depth, point forecasts, GPX import; free = 1 location per day; about $4.99/mo, $29.99/yr, $89.99 lifetime; 50% migration discount. Vendor claims. [V] same page.
- **onX Backcountry**: slope aspect layer, slope angle shading, avalanche forecast layer, ATES maps; coverage countries not stated on the page (mostly North America per reviewers; Europe/Japan not confirmed); free trial then paid. [V] https://www.onxmaps.com/backcountry/app/features/slope-aspect-map; [V-snippet] https://wildsnow.com/29249/digital-mapping-evolves-with-onx-backcountry/
- **CalTopo**: long-standing slope-angle and aspect shading (LIDAR-based in the US), the standard for backcountry planning; caution: ground slope is not snow-surface slope. [V-snippet] https://blog.caltopo.com/2013/01/16/slope-shading-revisited/, https://sectionhiker.com/slope-angle-shading-in-gaiagps-and-caltopo/
- **Gaia GPS, Outdooractive, Mapy.cz, Slopes/Ski Tracks**: Gaia (slope-angle layers; US-centric), Outdooractive (strong in DACH, routes + bulletins), Mapy.cz (excellent free European/Japan cartography), Slopes/Ski Tracks (tracking, no forecasting): all [unverified - recalled].
- **Skimap.org / OpenSkiMap / OpenSnowMap**: community maps built on OSM `piste:*` tags; OpenSkiMap = vector map of pistes/lifts with length, difficulty, grooming; OpenSnowMap = raster; OpenPisteMap defunct. OSM data is ODbL. [V-snippet] https://wiki.openstreetmap.org/wiki/Winter_sports. Piste maps cover resorts, not off-piste zones; Snowplango uses OpenSkiMap resort data [V] https://snowplango-web.pages.dev/how-it-works. Skimap.org (piste maps archive) [unverified - recalled].

### 3.15 Japan-specific

- **tenki.jp** (Japan Weather Association): ski-area snow depth/forecast pages for about 217-400 areas (two sources disagree on count) in a seasonal programme; the 2025-26 updates have ended and 2026-27 starts around December 2026; also articles about the 2026-27 winter outlook (Sea of Japan side may see less snow than average). No snow quality. [V-snippet/V] https://tenki.jp/lite/season/ski/ (accessed 2026-11-30). Japanese-language only.
- **Weathernews (weathernews.jp/s/ski/)**: rain radar + snow depth map, a "powder snow" category search, user-submitted "gelande reports" for conditions, about 400 areas; paid/free split not stated. [V] https://weathernews.jp/s/ski/. No documented quality model; relies on user reports.
- **SnowJapan, Japan Powder Guides ("Powderhounds"), Japow forecasting accounts, 360niseko, Hakuba reports**: not confirmed today (a search for 360niseko returned nothing). English-language Japan forecast content found: Snow-Forecast "Japan Weekly Snow Roundup" (human) and Mountainwatch weekly Japan forecast; both stop for summer and had not resumed for 2026-27 in the results. [V-snippet] https://www.mountainwatch.com/?p=44772. Others [unverified - recalled].
- **Avalanche**: Niseko Avalanche Research Center daily text bulletin (EN/JA; last of 2025-26 issued 2026-03-31, No. 115) and Japan Avalanche Network bulletins for Hakuba / SW Hokkaido (about 3 days per week). [V-snippet] https://www.niseko.ne.jp/ja/?p=113, https://hokkaidowilds.org/avalanche-bulletins-in-niseko. No national bulletin, no machine-readable standard found. JMA models are in Open-Meteo (MSM, GSM). [V] https://open-meteo.com/en/docs
- **Gap**: Japan's snow is characteristically cold-dry, strongly wind-modulated, with warm-front rain-on-snow at low elevation; no tool documents a quality model tuned for it.

### 3.16 Open-source / research

- **pow.fyi** (Ofekw/pow.fyi, MIT): free PWA "alternative to OpenSnow", 30+ North American resorts, base/mid/top toggle, 72 h hourly charts. SLR: 10:1 at 0 C rising to 20:1 below -15 C, +10-15% if humidity >= 80%, -10-20% if wind >= 30 km/h. Model blend: median of GFS/ECMWF/HRRR for precipitation. Roadmap: global coverage. 0 stars, 278 commits. No quality score. [V] https://github.com/Ofekw/pow.fyi
- **PowderCast** (greenido/PowderCast): free, open source, 200+ North American resorts, GFS/ECMWF/ICON/GEM weighted by past accuracy, 14-day forecast with confidence from model agreement, SNOTEL validation, NWS avalanche alerts. [V] https://powdercast.vercel.app/about. Licence not stated.
- **Snowplango**: 813 North American resorts, 0-100 scores for powder, carving, visibility, park with qualitative weights (powder: new snow 48 h, forecast 24 h, temperature, wind), data from Open-Meteo / OpenSkiMap / NOAA SNODAS; formulas not published; open-source status unknown. [V] https://snowplango-web.pages.dev/how-it-works
- **PowderHound** (b-dulaney, MIT): Colorado hourly forecasts, terrain conditions, avalanche info, threshold email alerts; no scoring. [V] https://github.com/b-dulaney/powder-hound
- **corncast** (smerdis/corncast): spring corn-snow forecasting; a good precedent for "sun/temperature crust by aspect" ideas; not read. [V-snippet] https://github.com/smerdis/corncast
- **skiweather.eu**: "powder report" with a "quality" column (average quality threshold above 6) and Powder Radar ranking upcoming powder using freezing level, wind and visibility; Alps only; operator unnamed; method undocumented; at capture the table was empty. [V] https://skiweather.eu/powder
- **Academic**: SLR machine learning is active research: Veals et al. 2025 (western US mountains, random forest greatly outperforms existing methods) and Pletcher et al. 2026 (CONUS, Weather and Forecasting); no public code was found in our search; US-trained. [V-snippet] https://www.inscc.utah.edu/~u0813947/sharing/Veals_etal_2025_v1.5.pdf, https://repository.library.noaa.gov/view/noaa/73136. We found no peer-reviewed "ski quality index"; a UBC course page gives about 8% water content as the optimum powder density. [V-snippet] https://www.eoas.ubc.ca/courses/atsc113/snow/met_concepts/07-met_concepts/07b-newly-fallen-snow-density/. Implication: a published, open, Alps+Japan-calibrated SLR/quality approach would itself be a contribution.
- Not found: any open project with per-aspect crust history, 3D zone ranking, or Alps/Japan scope. Our search tool cannot search GitHub directly, so absence is "not found in web search", not proof.

---

## 4. Comparison table

Legend: Y = yes/strong, P = partial/weak, N = none seen, ? = not verified. "Free" = meaningful free tier without payment. Sources are in section 3.

| Tool | Totals forecast | Quality / density | Per-aspect | Per-elevation | Explains "why" | 3D terrain | Avalanche context | Japan | French Alps | Free | Open source |
|---|---|---|---|---|---|---|---|---|---|---|---|
| OpenSnow | Y | Y (Powder Quality, SLR) | N (overlay only) | P | P (inputs listed) | P (3D maps, paid) | P (bulletins, N. America) | Y | P (Europe) | P (15-day + avy) | N |
| Snow-Forecast | Y | N | N | Y (3 bands) | N | N | N | Y | Y | P | N |
| Meteoblue | Y | N | N | P | P (model spread) | N | N | ? | Y | P | N |
| Windy | Y | N | N | N | P (model compare) | N | N | Y | Y | Y | N |
| yr.no | Y | N | N | N | N | N | N | Y | Y | Y | N (API open to use) |
| J2Ski | Y | N | N | P | N | N | N | ? | Y | P | N |
| OnTheSnow / Skiinfo | P | N | N | N | N | N | N | P (5 resorts) | P | Y | N |
| Bergfex | Y | N | N | P | N | N | P (warnings) | ? | Y | P | N |
| wePowder | Y | P (editorial) | P (editorial) | Y (depth bands) | P (written) | N | P (links) | N | Y | P | N |
| Powderguide | P | P (reporter) | P (reporter) | P | P (written) | N | P | N | Y | Y (reports) | N |
| Skitourenguru | N | N | P (terrain) | P | P (method papers) | N | Y (risk) | N | P | P | N |
| White Risk / SLF | P (new snow maps) | N | P (static terrain) | P | P | N | Y | N | N | P | N |
| Meteo-France BRA | N | N | Y (aspects in bulletin) | Y | Y (text) | N | Y | N | Y | Y | Open data (key) |
| FATMAP (defunct) | N | N | Y (layers) | P | N | Y | P | ? | ? | P | N |
| onX Backcountry | N | N | Y (layer) | N | N | Y | P | ? | ? | N | N |
| CalTopo / Gaia | N | N | Y (layers) | P | N | P | P | P | P | P | N |
| PeakVisor | N | N | N | P | N | Y | N | Y | Y | P | N |
| Outdooractive / Mapy.cz | N | N | N | N | N | P | P | ? | Y | P | N |
| OpenSkiMap | N | N | N | N | N | N | N | Y | Y | Y | Y (data ODbL) |
| tenki.jp / Weathernews | P | N / P (reports) | N | P | N | N | N | Y | N | Y | N |
| Powder Chaser | P | Y (ML, hidden) | N | Y (3 bands) | N | N | N | ? | ? | Y | N |
| pow.fyi | Y | P (variable SLR) | N | Y | P (rule visible in README) | N | N | N | N | Y | Y |
| PowderCast | Y | N | N | N (mid) | P (confidence) | N | P (NWS) | N | N | Y | Y |
| Snowplango | Y | Y (scores) | N | N | P (qualitative weights) | N | N | N | N | ? | ? |
| skiweather.eu | P | P (quality col) | N | P | N | N | N | N | Y | ? | N |

Reading the table: the empty cell cluster is "Per-aspect quality + Why + Japan + French Alps + Free + Open".

---

## 5 (gap). Where nobody (or nobody free/open) is good, ranked by user value x feasibility

Score = value (1-5) x feasibility with open data (1-5).

1. **Open, documented powder-quality model with a "why" panel (V5 x F4 = 20).** OpenSnow's score is paid and opaque; Powder Chaser and Snowplango are opaque; pow.fyi only does SLR. Publish the rules (temperature-dependent SLR, wind-slab/transport penalty, rain/warm-front penalty, density, new-snow depth thresholds), show each factor's contribution, and let users change preferences (fluffy vs deep vs steep). Feasible with Open-Meteo hourly data.
2. **Per band x aspect quality (V5 x F3 = 15).** No incumbent gives "north-facing at 2400 m" vs "south-facing at 1800 m". Use band temperature (lapse rate/freezing level), insolation (solar position x aspect x cloud), and wind exposure. Feasibility is medium: aspect-level sun and wind effects are heuristic, and cloud forecasts are noisy.
3. **Crust and history layer: "what's underneath" (V5 x F3 = 15).** Track the last N days per band x aspect: melt-freeze events, rain-on-snow, wind scour, previous storm totals; classify the base as supportive/crusted/dense. No product shows this. Without ground truth, label output as modelled and validate with user reports and bulletins.
4. **Alps + Japan side by side, with Japan-specific parameters (V4 x F4 = 16).** Few English tools handle JMA models and Japanese terrain; OpenSnow Japan is paid and human-led. Open-Meteo has JMA MSM/GSM. Expose model spread (ICON/ECMWF/JMA/AROME) as confidence.
5. **Free 3D terrain view that ranks runs/zones by modelled snow quality (V4 x F2 = 8; stretch).** FATMAP is gone, PeakVisor/onX/OpenSnow 3D are paid; no one ranks zones by forecast quality. Doable with open DEMs (e.g., Copernicus GLO-30, Japan GSI) and OSM runs, but heavy; deliver 2D band x aspect first, 3D as phase 2.
6. **Official avalanche context next to the quality score, in one place for FR + CH/AT/IT + JP (V4 x F3 = 12).** Pull EAWS CAAML v6 + Meteo-France BRA; show danger level, problems, and aspects/elevations, with deep links, and a "quality is not safety" disclaimer. Japan limited to link-outs to NPO bulletins. Don't rate risk.
7. **Tracking-out / pressure estimate (V3 x F2 = 6).** "How fast will it be skied out?" - weekend/holiday, lift capacity, accessibility, days since storm. No incumbent does this; data is weak (resort calendars, webcam counts). Offer a crude "pressure index" or leave as backlog.
8. **Honest uncertainty (V4 x F4 = 16).** Show model-spread ranges and probability bands rather than a single figure (PowderCast does a version for N. America; meteoblue shows spread; the paid OpenSnow Forecast Range is Premium). Cheap with multi-model fetches; cultural win.

Ordered final ranking: (1) transparent quality model, (4)+(8) multi-model Alps/Japan with confidence, (2) per band x aspect, (3) crust/history, (6) avalanche context, (5) 3D, (7) track-out.

### Where incumbents are strong - do NOT compete

- **Human forecaster narrative and trust**: OpenSnow Daily Snow, Powderguide PowderAlarm, Snow-Forecast Japan roundups, Mountainwatch. We can link to them.
- **Proprietary ML downscaling**: PEAKS 2.0 at 3 km, trained on proprietary history. We can only blend open models and calibrate with open observations.
- **Resort-reported operations**: lifts/runs open, base depths, grooming (OnTheSnow, Bergfex, resort feeds). Link out.
- **Avalanche risk and route-level risk**: SLF, Meteo-France, EAWS services, Skitourenguru. Safety-critical and liability-heavy; only surface and link.
- **Ground truth networks**: Powderguide ConditionsReport reporters, resort snow-safety teams.
- **Radar, webcams, severe weather**: OpenSnow, Windy, meteoblue.
- **Global brand/community**: forums (J2Ski, Snowheads, TGR) - not a goal.

---

## 6. Naming

### 6.1 `powder-atlas` collision check (2026-11-30)

- Web search for "Powder Atlas" ski/snow/app: no product or site named that; only generic results (Powder Project, OnTheSnow, Powder Chaser, Powder Tracker). [V-snippet]
- npm `https://registry.npmjs.org/powder-atlas` -> 404 (free); `powderatlas` -> 404. PyPI `https://pypi.org/pypi/powder-atlas/json` -> 404; `powderatlas` -> 404. [V] (checked via curl today)
- GitHub users/orgs: `powderatlas` -> 404, `powder-atlas` -> 404 (free) (api.github.com/users, status code). Repos named powder-atlas not searchable with our tools. [V]
- Domains: powderatlas.com has nameservers at Porkbun (registered; no live site reached), powderatlas.app on Cloudflare nameservers (registered; no live site reached); powder-atlas.com and powderatlas.org returned "no match / not found" in whois (appear unregistered). [V] whois/dig, not authoritative.
- Similar existing names: "Snow Atlas" / "SnowAtlas": GitHub users `snowatlas` and `snow-atlas` exist, snowatlas.com is registered (Network Solutions), no ski product surfaced in search. "Atlas" is a very crowded word in software; trademark search was not done.
- **Verdict**: low collision on `powder-atlas` itself; if the .com matters, powder-atlas.com (hyphen, unregistered) or a different TLD is available. Not legal advice.

### 6.2 Alternatives (checks: npm / PyPI status code, GitHub user, web search, domain via whois/dig)

| Name | npm | PyPI | GitHub user | Web search | Domain notes | Comment |
|---|---|---|---|---|---|---|
| firnatlas | 404 free | 404 free | 404 free | no product | firnatlas.com/.org unregistered | "Firn" = old compacted snow; may mislead (powder is the opposite) but distinctive |
| snowstrata | 404 free | 404 free | 404 free | none (similar: Snow Scope App, SnowTool) | snowstrata.com/.org unregistered | evokes layering/strata; no "powder" keyword |
| powderlens | 404 free | 404 free | 404 free | none found | powderlens.com parked (afternic, for sale); .app unknown | clear meaning; .com buyable |
| yukiscope | 404 free | 404 free | exists (200) | none found | yukiscope.com unregistered | "yuki" = snow (Japanese); less clear in French |
| powderscope | 404 free | 404 free | 404 free | none found | powderscope.com in use (Vercel DNS) | domain taken |
| snowlayers | 404 free | 404 free | exists (200) | n/a | snowlayers.app unclear | generic |
| firnline | 404 free | 404 free | exists (200) | n/a | firnline.com registered | taken-ish |
| sastrugi | 404 free | 404 free | exists (200) | n/a | sastrugi.app unclear | wind-sculpted snow, not powder |
| poudreuse | 404 free | 404 free | exists (200) | n/a | poudreuse.app unclear | French for powder snow; works for FR |
| powdercast | 404 free | 404 free | 404 free | collides with greenido/PowderCast (open-source, N. America) | n/a | avoid |
| deepline | taken | taken | n/a | n/a | n/a | avoid |

Candidate ranking: (1) `snowstrata`, (2) `powderlens`, (3) `firnatlas`, then `yukiscope`, `poudreuse`. Keep `powder-atlas` unless the team wants a name that reads in French/Japanese. Note: npm/PyPI 404 = name currently unregistered, not a guarantee against future squatting or trademark claims.

---

## 7. UX patterns worth borrowing (and avoiding)

Borrow:

1. **Forecast timeline by period** (Snow-Forecast night/AM/PM; OpenSnow three bars per day first chair / midday / afternoon). A day-part strip is easy to scan; our quality bar can follow the same three slots. [V] sources in 3.1-3.2.
2. **Elevation-band table** with Top/Mid/Base toggle and the freezing level drawn as a line across bands (Snow-Forecast, pow.fyi). Add a fourth row for "snow line / rain-snow limit". [V] 3.2, 3.16.
3. **Aspect-by-elevation rose or matrix** (new for most users): rows = elevation bands, columns = N, E, S, W (or 8 sectors), cell colour = quality, cell text = cm and surface state; hover shows the "why". Avalanche bulletins use the same rose pictogram (aspect + elevation) so users already know the idiom. [Bulletin rose: unverified - recalled; Meteo-France BRA contains aspects/elevations in text.]
4. **Colour scale with three to four named classes** (OpenSnow Excellent/Good/Okay; Snowplango 0-100) plus the number on tap. Use a colourblind-safe palette and don't rely on colour alone. [V] 3.1, 3.16.
5. **"Why" panel**: a short ranked list of positive and negative factors with numbers (e.g., "+ 24 cm new, SLR 17:1; - wind 45 km/h on ridge; - S aspect crust risk after sun 11-14 h"). OpenSnow lists inputs but no weights; pow.fyi shows its SLR rule in the README. We'd make the contributions visible. 
6. **Confidence display**: spread across models as a range band (PowderCast's high/low confidence from model agreement; meteoblue's multi-model uncertainty; OpenSnow's Forecast Range in Premium). Show "3 of 4 models agree". [V] 3.3, 3.5(PowderCast), 3.1.
7. **Resort/zone compare map** (OpenSnow Powder Finder): colour-coded markers by forecast snow with a time-range chip (24 h, 5 d, 10 d). Our map = ranking by quality, not just totals. [V] 3.1.
8. **Mobile layout**: single-column; sticky band selector; swipeable days; offline-capable PWA (pow.fyi). A static site can cache the last forecast JSON.
9. **Terrain overlays**: slope angle + aspect shading toggles (CalTopo / onX / OpenSnow 2026-27), with the standard 30-45 degree colour bands. Note ground slope is not snow-surface slope (CalTopo caution). [V] 3.14.
10. **Avalanche context as a persistent banner**, not buried: danger level (1-5), main problem, relevant aspects/elevations, link to the official bulletin and its issue time; grey out when the bulletin is stale or not issued (e.g., Niseko season ended 2026-03-31, Japan has gaps). [V-snippet] 3.15.
11. **Use units and language switch** (cm/inch, m/ft; EN/FR/JA). OpenSnow, Bergfex, tenki.jp show the language gap: tenki/Weathernews are Japanese-only, Powderguide German-first.
12. **Stale-data marker**: "model run 2026-11-30 06 UTC" per card (Snow-Forecast prints issue time).

Avoid (anti-patterns seen or inferred):

- **Fake precision**: single numbers ("23.4 cm") from a model that can be off by 2x; OpenSnow's use of the range midpoint in Powder Finder hides that range. Prefer ranges. [V] 3.1.
- **A single opaque 0-100 "conditions" number** (Snowplango, Powder Chaser): users can't contest it.
- **Gating the basic answer behind login or paywall** (OpenSnow shrinking free tier; Snow-Forecast login for 6-9-day map): the main source of user complaints. [V-snippet]
- **Models that always follow one source** (Snow-Forecast GFS complaint): show multiple models and disclose.
- **Dashboard clutter**: OpenSnow has 41 overlays; start with ~8.
- **Presenting snow quality as safety**: a green "Excellent powder" next to dangerous terrain; keep the avalanche banner adjacent and the wording explicit.
- **Auto-ranking steep zones without terrain safety context**; avoid anything resembling a route risk rating.
- **Ads and cookie walls** on a static site (meteoblue/J2Ski style) - not applicable if static.
- **Gamified "snow height prediction" style** is fun (Powderguide) but off-scope.

---

## 8. Open questions

1. Is there any free/open ground truth for the Alps and Japan (station snow depth, SLF/Meteo-France stations, JMA AMeDAS snow depth, webcam-derived depth)? Needed to calibrate/verify SLR and crust logic. Not researched here.
2. Open-Meteo non-commercial terms: acceptable for a static GitHub-Pages-hosted, donation-free project? Do builds run server-side (precompute JSON in CI) to avoid exposing keys and rate limits? Need to read the pricing/licence page (not covered on the fetched docs page).
3. Meteo-France BRA API requires authentication; does that conflict with "key-less"? A CI job with a project-held key that outputs static JSON would keep the client key-less; confirm licence for redistribution.
4. What does OpenSnow Powder Quality actually cover (Europe/Japan?) - their page doesn't say; test in-app would require a sign-up, which we avoided.
5. Which resorts/zones for v1? The one-line scope in the brief is French Alps + northern Japan; choose ~20 each and data for run geometry (OSM piste tags vs. hand-drawn off-piste zones).
6. Is Powder Chaser's "ML quality" backed by any reviews or published verification? It had no ratings at 2026-11-30.
7. 2021 OpenSnow paywall claim: unconfirmed; we have 2025 change evidence only. Don't cite 2021 publicly without a source.
8. wePowder: current pricing, whether a mobile app exists, and Pro feature set were not confirmed (home page 403).
9. Skitourenguru: current coverage and licensing; whether SLF/EAWS terms allow showing their ratings next to ours.
10. FATMAP user love: only vendor-side statements and press were read; consider reading Reddit/forum threads (r/skiing, r/backcountry, TGR) for the "what was missed" list before committing 3D scope.
11. Trademark/domain: recommend a trademark search for the final name; our whois checks are indicative only.
12. Are there existing academic works on aspect-dependent surface hoar/crust prediction usable as priors (SNOWPACK / Crocus)? Crocus (Meteo-France) and SNOWPACK (SLF) are physical snow-cover models; running them is a possibility but out of scope here [unverified - recalled].
