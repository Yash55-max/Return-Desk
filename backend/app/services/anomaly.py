from __future__ import annotations
from dataclasses import dataclass
from typing import Optional
import numpy as np
from sklearn.ensemble import IsolationForest
from app.models import AnomalyFeature, AnomalyResult

FEATURE_SPECS: list[tuple[str, str]] = [
    ("order_price_inr", "Order value (INR)"),
    ("hours_since_delivery", "Hours since delivery"),
    ("prior_returns_90d", "Prior returns (90d)"),
    ("return_rate", "Account return rate"),
    ("damage_severity", "Damage severity (0–10)"),
    ("min_image_hamming_distance", "Image hash distance"),
    ("missing_parts_count", "Missing parts count"),
    ("hard_mismatch_count", "Hard mismatch signals"),
]


@dataclass
class _DetectorState:
    model: IsolationForest
    means: np.ndarray
    stds: np.ndarray
    df_low: float
    df_high: float


_STATE: Optional[_DetectorState] = None


def _build_synthetic_history(seed: int = 42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n_normal = 600
    n_anom = 36

    # Normal returns distribution
    norm_price = np.clip(rng.lognormal(mean=9.4, sigma=0.75, size=n_normal), 500.0, 60000.0)
    norm_hours = np.clip(rng.uniform(24.0, 240.0, size=n_normal), 12.0, 360.0)
    norm_prior = rng.poisson(lam=0.35, size=n_normal).astype(float)
    norm_rate = np.clip((norm_prior + 1.0) / np.maximum(norm_prior + rng.integers(3, 18, size=n_normal), 1), 0.05, 0.35)
    norm_sev = np.clip(rng.normal(loc=4.2, scale=2.1, size=n_normal), 0.0, 9.0)
    norm_ham = np.clip(rng.normal(loc=34.0, scale=8.0, size=n_normal), 14.0, 64.0)
    norm_missing = np.clip(rng.poisson(lam=0.25, size=n_normal).astype(float), 0.0, 2.0)
    norm_mismatch = np.zeros(n_normal, dtype=float)

    normal = np.column_stack(
        [norm_price, norm_hours, norm_prior, norm_rate, norm_sev, norm_ham, norm_missing, norm_mismatch]
    )

    # Injected anomalous profiles (duplicate photos, rapid luxury returns, empty boxes, mismatch clusters)
    anom_price = rng.choice([45000.0, 85000.0, 250000.0, 1200000.0], size=n_anom)
    anom_hours = rng.uniform(0.5, 18.0, size=n_anom)
    anom_prior = rng.integers(3, 10, size=n_anom).astype(float)
    anom_rate = rng.uniform(0.55, 1.0, size=n_anom)
    anom_sev = rng.choice([0.0, 9.0, 10.0], size=n_anom)
    anom_ham = rng.choice([0.0, 2.0, 4.0, 28.0], size=n_anom)
    anom_missing = rng.integers(0, 5, size=n_anom).astype(float)
    anom_mismatch = rng.integers(1, 4, size=n_anom).astype(float)

    anomalies = np.column_stack(
        [anom_price, anom_hours, anom_prior, anom_rate, anom_sev, anom_ham, anom_missing, anom_mismatch]
    )

    return np.vstack([normal, anomalies])


def init_anomaly_detector() -> None:
    global _STATE
    X = _build_synthetic_history(seed=42)
    # Baseline statistics from the normal majority only (first 600 rows)
    normal_X = X[:600]
    means = normal_X.mean(axis=0)
    stds = np.where(normal_X.std(axis=0) > 1e-6, normal_X.std(axis=0), 1.0)

    model = IsolationForest(
        n_estimators=150,
        contamination=0.06,
        random_state=42,
    )
    model.fit(X)
    df_scores = model.decision_function(X)
    # Lower decision_function = more anomalous; anchor 0..100 cleanly across p2..p98
    df_low = float(np.percentile(df_scores, 2))
    df_high = float(np.percentile(df_scores, 98))
    if df_high <= df_low:
        df_high = df_low + 0.1

    _STATE = _DetectorState(
        model=model,
        means=means,
        stds=stds,
        df_low=df_low,
        df_high=df_high,
    )


def _ensure_state() -> _DetectorState:
    if _STATE is None:
        init_anomaly_detector()
    assert _STATE is not None
    return _STATE


def score_return_anomaly(
    *,
    order_price_inr: float,
    hours_since_delivery: float,
    prior_returns_90d: int,
    return_rate: float,
    damage_severity: int,
    min_image_hamming_distance: int,
    missing_parts_count: int,
    hard_mismatch_count: int,
) -> AnomalyResult:
    state = _ensure_state()
    vec = np.array(
        [[
            float(max(0.0, order_price_inr)),
            float(min(max(0.0, hours_since_delivery), 2160.0)),
            float(max(0, prior_returns_90d)),
            float(min(max(0.0, return_rate), 1.0)),
            float(min(max(0, damage_severity), 10)),
            float(min(max(0, min_image_hamming_distance), 64)),
            float(max(0, missing_parts_count)),
            float(max(0, hard_mismatch_count)),
        ]],
        dtype=float,
    )

    raw_df = float(state.model.decision_function(vec)[0])
    pred = int(state.model.predict(vec)[0])
    # Map raw decision_function -> 0 (very normal) .. 100 (highly anomalous)
    normalized = (state.df_high - raw_df) / (state.df_high - state.df_low)
    score = int(round(max(0.0, min(100.0, normalized * 100.0))))
    is_anomaly = bool(pred == -1 or score >= 65)

    # Explain top 3 contributing features by standardized distance from normal baseline
    z_scores = (vec[0] - state.means) / state.stds
    feature_items: list[AnomalyFeature] = []
    for idx, (key, label) in enumerate(FEATURE_SPECS):
        z = float(z_scores[idx])
        direction = "high" if z > 0.75 else "low" if z < -0.75 else "normal"
        feature_items.append(
            AnomalyFeature(
                feature=key,
                label=label,
                value=round(float(vec[0][idx]), 2),
                zScore=round(z, 2),
                direction=direction,  # type: ignore[arg-type]
            )
        )
    feature_items.sort(key=lambda f: abs(f.zScore), reverse=True)
    top_features = feature_items[:3]

    return AnomalyResult(
        score=score,
        isAnomaly=is_anomaly,
        model="IsolationForest",
        topFeatures=top_features,
    )
