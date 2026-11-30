"""Rule baselines on the dataset's columns, via the pipeline's own physics functions."""

from __future__ import annotations

import numpy as np
import pandas as pd

from powder_atlas.physics import density as rules

BASELINE_ORDER = (
    "fixed 10:1",
    "training median",
    "Hedstrom-Pomeroy",
    "Crocus",
    "Kuchera",
    "rule blend (mean)",
    "rule blend (median)",
)


def rule_baselines(df: pd.DataFrame, train_median: float) -> dict[str, np.ndarray]:
    """Density predictions (kg/m3) of every baseline for the rows of ``df``.

    Inputs are the production ones: precipitation-weighted 2 m temperature at the station
    (``t2m_pw``), 10 m wind (``wind10_pw``) and the maximum temperature below 500 hPa
    (``tmax_aloft_pw`` in degC, converted to kelvin). Members come from
    :func:`powder_atlas.physics.density.rule_ensemble_density` (clipped to its [30, 250] range).
    """
    t = df["t2m_pw"].to_numpy(float)
    w = df["wind10_pw"].to_numpy(float)
    tmax_k = df["tmax_aloft_pw"].to_numpy(float) + 273.15
    ens = rules.rule_ensemble_density(t, w, tmax_k)
    n = len(df)
    members = np.stack([ens["kuchera"], ens["hedstrom_pomeroy"], ens["crocus"]])
    return {
        "fixed 10:1": np.full(n, rules.fixed_ratio_density()),
        "training median": np.full(n, float(train_median)),
        "Hedstrom-Pomeroy": ens["hedstrom_pomeroy"],
        "Crocus": ens["crocus"],
        "Kuchera": ens["kuchera"],
        "rule blend (mean)": np.nanmean(members, axis=0),
        "rule blend (median)": ens["median"],
    }
