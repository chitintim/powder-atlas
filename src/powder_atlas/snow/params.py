"""Every tunable number of the powder model, in one frozen dataclass.

Labels: ``VERIFIED`` / ``CORRECTED`` mean the constant is marked so in the verification
addenda of research notes 03 and 04; ``HEURISTIC, to tune`` is our own choice. Literature
constants that the physics functions already own (Magnus, Wang, Kuchera, Crocus, Hedstrom and
Pomeroy, settling, albedo, wind threshold) stay in ``powder_atlas.physics.constants`` and are
not repeated here. See docs/design/02_powder_quality_model.md section 10.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class ModelParams:
    # ---------------------------------------------------------------- band meteorology (s3)
    # Pressure levels below ground + this margin are model extrapolations. HEURISTIC, to tune.
    level_margin_m: float = 50.0
    # Lapse-rate clamp for temperature extrapolation, K/km (dry adiabat .. modest inversion).
    # HEURISTIC, to tune.
    lapse_clamp_k_per_km: tuple[float, float] = (-9.8, 3.0)
    # Below the model's own surface height the temperature is the 2 m value moved with a FIXED
    # lapse rate, and the dew point with its own (signed, K/km: negative = colder with height).
    # The first observation check (docs/evaluation/02_first_observation_check.md, sections 3, 4,
    # 6) showed that a lapse inferred from the first pressure level put 1800 m at +5 C under a
    # cell at -3 C (les-deux-alpes) and moved 200 to 260 m below the cell by only 0.0 to 0.3 K
    # (Utah), while a fixed 6.5 K/km did better at all four SNOTEL sites. -6.5 is the standard
    # atmosphere. HEURISTIC, motivated by that check; not tuned on it.
    below_surface_lapse_k_per_km: float = -6.5
    # Dew-point lapse, K/km, used to rebuild RH below the cell. About -2 K/km is a common
    # approximation for the free atmosphere (recalled; UNVERIFIED, no source read). HEURISTIC.
    below_surface_dewpoint_lapse_k_per_km: float = -2.0
    # Weight of the free-air (column) wind in the band wind: base, mid, top. HEURISTIC, to tune.
    wind_weight_by_band: tuple[float, float, float] = (0.0, 0.5, 1.0)
    # Multiplier on model precipitation per band (hook for fitting; all 1). HEURISTIC hook.
    precip_scale_by_band: tuple[float, float, float] = (1.0, 1.0, 1.0)
    # Rain-snow line is "near" when the snow fraction is inside this open interval ...
    rsl_fs_lo: float = 0.1  # HEURISTIC, to tune
    rsl_fs_hi: float = 0.9  # HEURISTIC, to tune
    # ... in an hour with at least this much precipitation, mm. HEURISTIC, to tune.
    rsl_min_precip_mm: float = 0.1
    # Free-air (pressure-level) wind divided by this gives a 10 m equivalent, used for the
    # transport threshold, the exchange coefficient and the Crocus density member. Li & Pomeroy's
    # threshold is a 10 m wind. HEURISTIC, to tune (review 2026-11-30, M3).
    free_air_to_10m_ratio: float = 1.5
    # Hand-over between source models (M11): offset the later model's temperature by the mean
    # difference over the last 24 h and fade it out over this many hours. Measured on the
    # 2026-11-30 cache: median |step| in band temperature 1.5 K (base), 1.1 K (mid), 0.1 K (top);
    # the offset from 2 m differences made it WORSE (2.6, 1.8, 1.2 K) because the steps come from
    # the profile and cell-height change, not from a 2 m bias. So this is OFF until the two
    # models' band temperatures can be compared in the overlap. HEURISTIC.
    handover_correction: bool = False
    # Band-level hand-over correction (docs/evaluation/04_model_handover.md): for bands below
    # BOTH models' cells, add the mean (primary - fallback) band temperature of the last
    # ``handover_window_h`` hours to the fallback after the hand-over, fading over
    # ``handover_fade_h``. Bands above a cell get nothing. Separate from the flag above, which
    # keeps the old resort-wide 2 m offset (measured worse). NOT ADOPTED: on the 2026-11-30
    # cache it applies to 33 of 108 band cases and raises the median |step| from 1.47 to 1.79 K
    # (docs/evaluation/04_model_handover.md), so it stays OFF.
    handover_band_correction: bool = False
    handover_window_h: int = 24
    handover_fade_h: float = 48.0
    # Days after a hand-over are 'low' confidence if the two models' precipitation totals over
    # the last 72 h before it differ by more than this factor. HEURISTIC.
    handover_precip_window_h: int = 72
    handover_precip_ratio: float = 2.0
    # Wind speed cap used in the new-snow density formula, m/s (Crocus paper gives no wind
    # height). HEURISTIC, to tune.
    u_dens_cap_ms: float = 8.0
    # Longest gap (h) that is filled by linear interpolation. Spec section 2.
    gap_fill_max_h: int = 3

    # ------------------------------------------------------------------ accumulation (s5.3b,c)
    eps_snow_mm: float = 0.1  # smallest hourly snowfall that makes a cohort. HEURISTIC, to tune
    rain_min_mm: float = 0.2  # smallest hourly rain that wets the snow. HEURISTIC, to tune
    # Snowfall below eps_snow_mm is carried in a pending bucket and added to the next cohort (M8).
    storm_gap_h: int = 6  # snow-free hours that end a storm. HEURISTIC, to tune
    tw_wet_c: float = 0.0  # snow falling at/above this wet-bulb is wet. HEURISTIC, to tune
    # Liquid water given by an hour of wet snowfall, per unit of the rain share of that hour's
    # precipitation (liquid added = l_wetfall * (1 - snow fraction)). HEURISTIC, to tune.
    l_wetfall_mm: float = 1.0
    l_max_mm: float = 10.0  # liquid water cap in the surface layer. HEURISTIC, to tune
    m_act0_mm: float = 2.0  # wetted mass with no liquid water. HEURISTIC, to tune
    k_wet: float = 2.0  # extra wetted mm w.e. per mm of liquid. HEURISTIC, to tune

    # ------------------------------------------------------------------------- wind (s5.3d)
    # Transport threshold: Li & Pomeroy 1997 via Gadde & van de Berg 2024 (physics.wind).
    u_range_ms: float = 5.0  # speed above threshold for full strength. HEURISTIC, to tune
    f_erode_per_h: float = 0.08  # erodible share lost per hour at full strength. HEURISTIC
    kappa_pack_per_h: float = 0.15  # packing rate at full strength. HEURISTIC, to tune
    rho_wp_kg_m3: float = 280.0  # wind-packed density (slab range 250-400 recalled). HEURISTIC
    eta_deposit: float = 0.85  # share of eroded snow that lands in the band. HEURISTIC, to tune
    erodible_age_h: float = 72.0  # older snow is sintered. HEURISTIC, to tune
    rho_pmax_kg_m3: float = 200.0  # denser snow is not powder and not erodible. HEURISTIC

    # ------------------------------------------------------------------ energy / melt (s5.3e)
    slope_deg: float = 30.0  # reference slope (contract)
    # Settling time scale: tau = tau0 * exp(c4 * max(0, -T_band)). tau0 = 200 h is FSM2's
    # (Essery 2015 Eq. 19, VERIFIED). c4 = 0.04 per K is the CLM5/Anderson metamorphism
    # temperature factor (VERIFIED, research 04 addendum). Putting c4 into FSM2's relaxation
    # form is OUR choice (HEURISTIC, to tune). tau = 200 h at 0 C, 298 h at -10 C, 445 h at -20 C.
    settle_cold_c4_per_k: float = 0.04
    # Exchange coefficient h = h0 + h1 * min(u, u_cap), W/m2/K. HEURISTIC, to tune.
    h0_wm2k: float = 6.0
    h1_wm2k_per_ms: float = 2.5
    u_cap_ms: float = 10.0
    # Amended 2026-11-30: net longwave of a 0 C snow surface, LW = -lw_clear * (1 - k * c^2),
    # c = cloud fraction. A 0 C surface emits about 315 W/m2; clear winter skies return 220-240
    # (physical motivation only). HEURISTIC, to tune.
    lw_clear_wm2: float = 85.0
    lw_cloud_k: float = 0.9
    # Daytime effective cloud fraction c_eff = min(cloud, 1 - min(1, DNI / this)); at night the
    # model's cloud cover is used. HEURISTIC, to tune (the model's cloud and DNI can disagree).
    dni_clear_ref_wm2: float = 700.0
    q_melt_min_wm2: float = 0.0  # extra energy needed before melt starts. HEURISTIC, to tune
    cloud_default_pct: float = 50.0  # cloud cover used when the model has none. HEURISTIC
    # Refreeze: the same energy balance Q < 0 with liquid water present, and the air must be
    # below this ceiling (a clear-night Q is negative up to several degrees). HEURISTIC.
    refreeze_t_max_c: float = 3.0
    melt_wet_min_mm: float = 0.1  # smallest hourly melt that wets the surface. HEURISTIC
    n_rf_h: int = 3  # freezing hours needed to form a crust. HEURISTIC, to tune
    # Least liquid (melt + rain + wet-snowfall liquid, mm w.e.) in one wet episode that types a
    # crust. HEURISTIC, to tune. Separate from the per-hour wet-snowfall liquid (l_wetfall_mm,
    # which is scaled by the rain share of the hour), so one marginal hour never crusts.
    crust_min_melt_mm: float = 1.0
    r_rain_crust_mm: float = 2.0  # rain share that makes a rain crust. HEURISTIC, to tune
    rho_crust_kg_m3: float = 400.0  # density of a crusted cohort. HEURISTIC, to tune
    # A non-powder skin on top is "breakable" if it is at most this thick (cm). Measured in
    # depth, so it does not depend on how the snowfall was cut into hourly cohorts (M7).
    skin_cm: float = 2.0  # HEURISTIC, to tune
    alb0: float = 0.70  # albedo at the start of the window. HEURISTIC, to tune

    # Cohort merge rule (implementation detail, documented in spec 5.3). When a cell has more
    # than this many cohorts, adjacent older cohorts of the same kind are merged (mass kept).
    cohort_soft_max: int = 40

    # --------------------------------------------------------------- derived quantities (s5.5)
    n_surf_cm: float = 10.0  # depth of the "surface layer" for density and wind. HEURISTIC
    d_dust_cm: float = 10.0  # less than this over a crust is "dust on crust". HEURISTIC
    d_unknown_cm: float = 40.0  # thinner than this and base unknown: flag. HEURISTIC (M1)
    # Early-season gate: if the model's own snow depth at the grid cell is below this (m) at the
    # snapshot, `underneath` is capped. The model depth is a gate only, never reported. M1.
    gate_snow_depth_m: float = 0.30  # HEURISTIC, to tune
    gate_underneath_cap: float = 0.40  # HEURISTIC, to tune
    # Amended 2026-12-21 (docs/evaluation/08_ground_evidence.md). The gate fires on the BEST
    # evidence of snow on the ground. A bulletin snow-depth figure uses ``gate_snow_depth_m``
    # (above). The weather model's cell depth is a coarse average of valleys and peaks and read
    # 29 cm at Val Thorens against 40 to 110 cm in the bulletin, so it fires only below this
    # lower value (m). HEURISTIC, from 16 French resorts on one day: see the note.
    gate_model_cell_m: float = 0.05  # HEURISTIC
    ground_max_age_days: int = 7  # a bulletin table older than this is not used. HEURISTIC
    ground_extrap_m: float = 300.0  # table end held this far beyond its rows, then none. HEURISTIC
    pk_const_cm_kg_m3: float = 3464.0  # 0.8 * 43.3 * 100, SNOWPACK; adapted from Jamieson 1998
    pk_layer_cm: float = 30.0  # top part of the run used for the penetration depth. HEURISTIC
    layer_min_swe_mm: float = 5.0  # layering index: least storm mass. HEURISTIC, to tune
    layer_min_cohorts: int = 4  # layering index: least cohorts. HEURISTIC, to tune
    g_thr: float = 0.15  # layering index threshold. HEURISTIC, to tune
    drho_min_kg_m3: float = 15.0  # least top/bottom density difference. HEURISTIC, to tune
    sunshine_dni_wm2: float = 120.0  # WMO sunshine threshold (recalled)
    refill_start_h: int = 1  # refill window: hours after the snapshot (09:00 -> 10:00 stamp) ...
    refill_end_h: int = 7  # ... to 16:00 local. Contract.
    # If a 09:00 snapshot lies at most this many hours after the last forecast hour, the last
    # hour is used instead (happens in the east of UTC when the run is in the local morning:
    # the weather window is whole UTC days). HEURISTIC.
    # (Amended 2026-11-30: was 6.) A snapshot may be taken at most this many hours before 09:00
    # local (the last hour of the data is used); beyond it the day is left out of the files.
    snapshot_slack_h: int = 1
    # A daily aggregate (calendar-day min/max/sum, 24 h and 72 h snow sums) needs at least this
    # many valid hours out of 24 (out of 72 in proportion); otherwise it is null.
    day_min_hours: int = 22

    # ------------------------------------------------------------------ components (s6)
    depth_scale_cm: float = 15.0  # depth = 1 - exp(-d / scale). HEURISTIC, to tune
    # Density anchors (kg/m3, value), linear between, clamped outside. Amended 2026-11-30
    # (more forgiving of settled snow). HEURISTIC, to tune.
    density_anchors: tuple[tuple[float, float], ...] = (
        (50.0, 1.00),
        (80.0, 0.95),
        (100.0, 0.88),
        (150.0, 0.65),
        (200.0, 0.35),
        (250.0, 0.15),
        (300.0, 0.05),
    )
    wind_pack_penalty: float = 0.85  # wind = (1 - this * w10) * (1 - scour_penalty * sigma)
    wind_scour_penalty: float = 0.4
    scour_min_mm: float = 1.0  # E24 needed to count as scoured. HEURISTIC, to tune
    loaded_min_mm: float = 2.0  # D24 needed to count as loaded. HEURISTIC, to tune
    scour_share: float = 0.25  # E24 share of (E24 + pack) for the scoured flag. HEURISTIC
    wind_affected_w10: float = 0.25  # HEURISTIC, to tune
    wind_slab_w10: float = 0.6  # HEURISTIC, to tune
    # Surface factor by top state. HEURISTIC, to tune.
    s_top: dict[str, float] = field(
        default_factory=lambda: {
            "none": 1.0,
            "wet": 0.35,
            "sun": 0.30,
            "melt_freeze": 0.20,
            "rain": 0.15,
        }
    )
    # Sun term: melt energy max(Q,0) summed since the last snowfall (at most 24 h), MJ/m2.
    # 0.3 MJ/m2 is 1 mm of melt, 2.3 MJ/m2 is 7 mm. HEURISTIC, to tune (M9).
    sun_lo_mj: float = 0.3
    sun_hi_mj: float = 2.3
    sun_max_cut: float = 0.5  # largest cut from sun. HEURISTIC, to tune
    layer_penalty_max: float = 0.5  # upside-down: largest cut, reached at g_full_penalty
    g_full_penalty: float = 0.6  # |G| of the full cut (ramp G -0.15 .. -0.6). HEURISTIC
    # Penalty by what lies under the run; applied as 1 - p * (1 - r). HEURISTIC, to tune.
    p_type: dict[str, float] = field(
        default_factory=lambda: {
            "unknown": 0.35,
            "settled": 0.0,
            "firm": 0.0,
            "wind_slab": 0.25,
            "sun": 0.40,
            "melt_freeze": 0.55,
            "rain": 0.65,
            "wet": 0.35,
        }
    )

    # -------------------------------------------------------------------- classes (s7)
    settled_age_h: float = 48.0  # HEURISTIC, to tune
    settled_min_cm: float = 5.0  # HEURISTIC, to tune
    cold_rho_kg_m3: float = 90.0  # HEURISTIC, to tune
    cold_t24_c: float = -5.0  # HEURISTIC, to tune
    heavy_rho_kg_m3: float = 120.0  # HEURISTIC, to tune
    firm_cm: float = 2.0  # thinner than this is "firm". HEURISTIC, to tune
    rain_on_snow_mm: float = 1.0  # HEURISTIC, to tune

    # ------------------------------------------------------------------- text (s8)
    why_limit: float = 0.75  # a component under this is a limiting factor. HEURISTIC
    why_layer_limit: float = 0.95
    why_asset: float = 0.85  # a component at least this is an asset. HEURISTIC
    why_max_sentences: int = 5
    cold_context_t_c: float = -8.0  # HEURISTIC
    depth_round_below_cm: float = 20.0  # displayed depths: 1 cm steps below this, 5 cm from it
    depth_round_step_cm: float = 5.0
    density_round_kg_m3: float = 5.0
    # Very light / light / medium bins (kg/m3). The last one equals ``heavy_rho_kg_m3`` so the
    # sentence "medium-weight" and the class ``heavy_powder`` never disagree.
    density_bins_kg_m3: tuple[float, float, float] = (70.0, 100.0, 120.0)  # conventions
    dusting_max_cm: float = 3.0  # "a dusting" is said only up to this depth; above it, a number
    headline_good: int = 60  # HEURISTIC
    headline_mixed: int = 30  # HEURISTIC
    headline_caveat_below: float = 0.9  # HEURISTIC

    # -------------------------------------------------------------------- confidence (s8.3)
    conf_lapse_k_per_km: float = 6.5  # reduce model temperatures to the mid band. HEURISTIC
    conf_precip_small_mm: float = 1.0  # HEURISTIC
    conf_precip_good: float = 0.3  # relative difference. HEURISTIC
    conf_precip_ok: float = 0.6  # HEURISTIC
    conf_t_critical_c: float = 2.0  # mid band |T| within this: phase is critical. HEURISTIC
    conf_dt_good_k: float = 1.5  # HEURISTIC
    conf_dt_bad_k: float = 3.0  # HEURISTIC
    conf_phase_diff: float = 0.5  # |fs - Jennings p| above this is a disagreement hour
    conf_phase_hours: int = 3  # this many disagreement hours count as bad. HEURISTIC
    conf_lead_points: tuple[tuple[float, int], ...] = ((24.0, 2), (72.0, 1), (120.0, 0))
    conf_lead_far_points: int = -1
    conf_past_points: int = 1
    # Past days are archived short-range forecast, not observation: never above this level.
    conf_past_cap: str = "medium"
    conf_high_sum: int = 3
    conf_medium_sum: int = 1


DEFAULT_PARAMS = ModelParams()
