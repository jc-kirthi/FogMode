# Risk Engine & Decision Explanation Guide

Implemented in `backend/core/`.

## 1. Monte Carlo Formulation

For each evaluation, `evaluate_connection_risk()` runs **2,000 deterministically seeded trials** (`MONTE_CARLO_SAMPLES = 2000`):

$$P(\text{miss}) = \Pr\left[A_1 + T > D_2 - c\right]$$

Where:
- **$A_1$ (Leg 1 delay):** Sampled from `max(0, leg1_expected_delay + Gauss(0, leg1_sigma))`, where `leg1_expected_delay = base_delay + fog_drift_minutes` and `leg1_sigma = max(2.0, freshness_spread * fog.uncertainty_multiplier)`.
- **$T$ (Platform transfer time):** Sampled from a triangular distribution `(min_minutes, mode_minutes, max_minutes)` computed by `estimate_transfer_time()`.
- **$D_2$ (Leg 2 delay):** Sampled from `max(0, leg2_expected_delay + Gauss(0, leg2_sigma))` — capturing the real-world phenomenon where Leg 2 delay can save a tight connection (`saved_by_leg2_delay_pct`).
- **$c$ (Boarding cutoff):** `journey.boarding_cutoff_minutes` (default 3 min).

Outputs include `p_miss`, `expected_margin_minutes`, `margin_p10_minutes`, `margin_p50_minutes`, and `margin_p90_minutes`.

## 2. Data Freshness (`backend/core/freshness.py`)

- **Live:** Direct feed observation `<= 6.0` min old (`base_sigma + 0.25 * age`).
- **Estimated:** Observation `> 6.0` and `< 12.0` min old, or `ESTIMATED_CORRIDOR` source.
- **Stale:** Observation `>= 12.0` min old or missing (`age_minutes = 999.0`). Uncertainty spread widens monotonically with age.

## 3. Transfer-Time Intelligence (`backend/core/transfer.py`)

- **Same verified platform:** Base `(1.5, 2.5, 4.0)` min.
- **Different / unverified platforms:** Base depends on `StationLayout` (`small_overbridge`, `major_junction_overbridge`, `subway_escalator`, `terminal_concourse`), plus contingency if unverified.
- **Passenger adjustments:** Additive bounds for `elderly`, `luggage_count` / `heavy_luggage`, `wheelchair`, and `walking_speed` (`slow`, `normal`, `brisk`).

## 4. Fog Intelligence (`backend/core/fog.py`)

Analyses upstream `CorridorTrainObservation` items:
- `CLEAR`: `< 12` min mean delay (`drift=0.05/min`, `mult=1.0`)
- `MODERATE_FOG`: `>= 1` train 20+ min late or mean `>= 12` min (`drift=0.18/min`, `mult=1.12`)
- `DENSE_FOG`: `>= 1` train 40+ min late or mean `>= 25` min (`drift=0.35/min`, `mult=1.28`)
- `SEVERE_FOG`: `>= 2` trains 40+ min late or mean `>= 42` min (`drift=0.55/min`, `mult=1.45`)

When Leg 1 updates go silent (`> 6` min), `uncertainty_multiplier` scales up to `+25%`.

## 5. Alert Policy & Hysteresis (`backend/core/alert_policy.py`)

- **CALM:** `p_miss < 15%`
- **WATCH:** `15% <= p_miss <= act_threshold`
- **ACT:** `p_miss > act_threshold` (`50%` default; `42%` early threshold when `early_threshold_enabled` and `elderly`/`wheelchair`/`early` tone; or `custom_act_threshold` in `[25%, 70%]`)
- **UNKNOWN:** Active whenever `leg1_freshness.is_stale` is true, **unless** `p_miss >= 65%` with action lead time, severe fog, or `p_miss >= 70%` (escalates to `ACT` so urgent risk is never hidden).
- **Deduplication & Hysteresis:** Quantizes `p_miss` into 5% buckets (`{journey_id}:{state}:{backup}:{bucket}`), requires state change or `>= 15`-pt jump, and suppresses identical alerts via conditional writes.

## 6. Decision Explanation (`backend/core/explanation.py`)

`build_decision_explanation()` produces transparent, non-ML explanations summarizing received observations, data age, delays, transfer bounds, connection margin percentiles, fog multiplier, alert gating reason, and recommended action.
