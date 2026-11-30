"""Physical and model constants, each with its source.

Status words: VERIFIED / CORRECTED come from the research verification addenda
(docs/research/03 and 04, 2026-11-30). HEURISTIC means "our choice, to tune".
"""

from __future__ import annotations

# --- Thermodynamics -------------------------------------------------------------------------
# Magnus form e_s = A * exp(B*T / (T + C)), e_s in hPa, T in deg C.
# Alduchov & Eskridge 1996, J. Appl. Meteorol. 35:601-609 (AERK set; recalled, the paper was
# not re-read in the verification pass). Over water, valid about -40..+50 C.
MAGNUS_WATER_A_HPA = 6.1094
MAGNUS_WATER_B = 17.625
MAGNUS_WATER_C_C = 243.04
# Over ice, valid about -80..0 C (same paper, same status).
MAGNUS_ICE_A_HPA = 6.1121
MAGNUS_ICE_B = 22.587
MAGNUS_ICE_C_C = 273.86

# Psychrometer constant: e = e_s(Tw) - A_PSY * (1 + A_PSY_T * Tw) * p * (T - Tw), p in hPa.
# Ventilated psychrometer value 6.6e-4 K^-1 with the 1.15e-3 temperature term, as given in the
# WMO Guide to Meteorological Instruments (WMO-No. 8) and Sprung's formula. Recalled, not
# re-read. Wang et al. 2019 solve Tw the same way (Shuttleworth 2012 wet-bulb depression).
PSYCHROMETER_A_PER_K = 6.6e-4
PSYCHROMETER_A_TEMP_COEF_PER_C = 1.15e-3

# Stull 2011 wet-bulb (J. Appl. Meteorol. Climatol. 50:2267-2269); VERIFIED in addendum 03.
STULL_COEFFS = {
    "k1": 0.151977,
    "k2": 8.313659,
    "k3": 1.676331,
    "k4": 0.00391838,
    "k5": 0.023101,
    "k6": 4.686035,
}

# International Standard Atmosphere, troposphere (ISO 2533:1975):
# p = P0 * (1 - L*h/T0)^(g*M/(R*L)); written as (1 - 2.25577e-5 h)^5.25588.
ISA_P0_HPA = 1013.25
ISA_H_COEF_PER_M = 2.25577e-5
ISA_EXPONENT = 5.25588
ISA_MAX_HEIGHT_M = 11000.0

KELVIN_OFFSET = 273.15  # exact definition

# --- Rain / snow ----------------------------------------------------------------------------
# Wang et al. 2019, GRL 46:13825, Eq. 1-2. fs = 1/(1 + a*exp(b*(Tw + c))), Tw in deg C
# (the paper prints "K"; the 50 % point of 0.81 C only works for Tw in C). VERIFIED.
WANG_A = 6.99e-5
WANG_B_PER_K = 2.0
WANG_C_K = 3.97

# Jennings et al. 2018, Nature Commun. 9:1148, Suppl. Table 2, bivariate model:
# p_snow = 1/(1 + exp(alpha + beta*Ts + gamma*RH)); Ts in C, RH in %. VERIFIED.
JENNINGS_ALPHA = -10.04
JENNINGS_BETA = 1.41
JENNINGS_GAMMA = 0.09

# --- New-snow density -----------------------------------------------------------------------
# Kuchera SLR (Rosenow, Reeves & Tripp 2023, WAF 38:2135; Veals et al. 2025, WAF 40, Eq. 2).
# CORRECTED in addendum 03: the steeper slope (2) applies when Tmax is ABOVE the breakpoint.
KUCHERA_BREAK_K = 271.16
KUCHERA_BASE_SLR = 12.0
KUCHERA_SLOPE_WARM = 2.0  # Tmax > 271.16 K
KUCHERA_SLOPE_COLD = 1.0  # Tmax <= 271.16 K
# Clip range of the SLR: our choice (HEURISTIC), not from the papers.
SLR_MIN = 4.0
SLR_MAX = 30.0

# Hedstrom & Pomeroy 1998 (as in Helfricht et al. 2018 HESS 22:2655, Eq. 3; VIC snow_utility.c):
# rho = 67.92 + 51.25*exp(T/2.59), T in C. VERIFIED with a source conflict: Helfricht prints
# 51.52, VIC codes 51.3; 51.25 reproduces Pomeroy & Brun's "143 at +1 C".
HP_A = 67.92
HP_B = 51.25
HP_C_C = 2.59

# Crocus / Pahaut (Vionnet et al. 2012, GMD 5:773, Eq. 1; SNOWPACK PAHAUT). VERIFIED.
# rho = max(50, 109 + 6*(Ta - Tfus) + 26*sqrt(U)); Ta - Tfus in K (= deg C), U in m/s.
CROCUS_A = 109.0
CROCUS_B = 6.0
CROCUS_C = 26.0
CROCUS_MIN_KG_M3 = 50.0

# Final clip of the new-snow density estimate: our choice (HEURISTIC; D6).
NEW_SNOW_RHO_MIN_KG_M3 = 30.0
NEW_SNOW_RHO_MAX_KG_M3 = 250.0
FIXED_RATIO_SLR = 10.0  # the "10:1" baseline

WATER_DENSITY_KG_M3 = 1000.0

# --- Settling (Essery 2015, GMD 8:3867, Eq. 19 + Table 2; FSM2 SNOW.F90). VERIFIED ----------
SETTLE_TAU_H = 200.0
SETTLE_RHO_MAX_COLD_KG_M3 = 300.0
SETTLE_RHO_MAX_MELT_KG_M3 = 500.0
FSM_FRESH_RHO_KG_M3 = 100.0

# --- Albedo (Essery 2015 Eq. 10 + Table 2; FSM2 SWRAD.F90). VERIFIED -----------------------
ALBEDO_MIN = 0.5
# The paper's Table 2 prints 0.8; the FSM2 code and FSMsci.tex use 0.85. We use 0.85 for fresh
# powder (addendum 04 recommendation).
ALBEDO_MAX = 0.85
ALBEDO_MAX_PAPER = 0.8
ALBEDO_TAU_COLD_H = 1000.0
ALBEDO_TAU_MELT_H = 100.0
ALBEDO_SNOWFALL_SCALE_KG_M2 = 10.0

# --- Wind -----------------------------------------------------------------------------------
# Li & Pomeroy 1997 (J. Appl. Meteorol. 36:205), as quoted by Gadde & van de Berg 2024
# (The Cryosphere 18:4933) attributing to Dery & Yau 1999 / Li & Pomeroy 1997. VERIFIED
# (secondary; the Li & Pomeroy body text was paywalled).
WIND_THRESHOLD_A = 9.43
WIND_THRESHOLD_B = 0.18
WIND_THRESHOLD_C = 0.0033

# Driftability index (Vionnet et al. 2012, GMD 5:773, Eqs. 10-12; CLM5 tech note Eq. 8.50).
DRIFT_A = -2.868
DRIFT_B_PER_MS = 0.085
DRIFT_F_A = 1.25
DRIFT_F_B = 0.0042
DRIFT_F_RHO0_KG_M3 = 50.0
# CLM5 simplified mobility index M_O = -0.069 + 0.66*F(rho).
DRIFT_CLM5_M0 = -0.069
DRIFT_RHO_WEIGHT = 0.66

# --- Energy ---------------------------------------------------------------------------------
LATENT_HEAT_FUSION_MJ_KG = 0.334  # FSM2 docs/FSMsci.tex constants table. VERIFIED

# --- Vertical interpolation -----------------------------------------------------------------
# Lapse clamp for temperature extrapolation, K per km of height (dT/dz). HEURISTIC:
# -9.8 is the dry-adiabatic lapse; +3 allows a modest inversion.
LAPSE_MIN_K_PER_KM = -9.8
LAPSE_MAX_K_PER_KM = 3.0
