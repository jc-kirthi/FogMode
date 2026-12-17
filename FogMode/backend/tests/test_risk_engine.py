"""Unit tests for Dhundh Phase 1 core domain & 2,000-sample Monte Carlo risk engine."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from backend.core import (
    MONTE_CARLO_SAMPLES,
    CandidateTrain,
    CorridorTrainObservation,
    DataSourceKind,
    FogSeverity,
    FreshnessLabel,
    Journey,
    PreviousAlertSnapshot,
    RiskState,
    StationLayout,
    TrainLeg,
    TrainObservation,
    TravellerProfile,
    assess_freshness,
    estimate_transfer_time,
    evaluate_alert_policy,
    evaluate_connection_risk,
    run_what_if_simulation,
)

IST = timezone(timedelta(hours=5, minutes=30))


def _base_time() -> datetime:
    return datetime(2026, 12, 18, 21, 0, tzinfo=IST)


def _ananya_journey(
    *,
    elderly: bool = True,
    luggage_count: int = 2,
    wheelchair: bool = False,
    leg1_pf: str | None = "2",
    leg2_pf: str | None = "4",
    pf_verified: bool = True,
) -> Journey:
    base = _base_time()
    return Journey(
        journey_id="j-ananya-01",
        title="Home for winter",
        leg1=TrainLeg(
            train_number="12301",
            train_name="Howrah Rajdhani",
            origin_station="NDLS",
            destination_station="CNB",
            scheduled_departure=base - timedelta(hours=4),
            scheduled_arrival=base + timedelta(minutes=40),  # 21:40
            platform=leg1_pf,
            platform_verified=pf_verified,
        ),
        leg2=TrainLeg(
            train_number="12419",
            train_name="Gomti Express",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=65),  # 22:05 (25m buffer)
            scheduled_arrival=base + timedelta(hours=2, minutes=30),
            platform=leg2_pf,
            platform_verified=pf_verified,
        ),
        junction_station="CNB",
        station_layout=StationLayout.MAJOR_JUNCTION_OVERBRIDGE,
        boarding_cutoff_minutes=3,
        traveller=TravellerProfile(
            elderly=elderly,
            luggage_count=luggage_count,
            heavy_luggage=luggage_count >= 2,
            wheelchair=wheelchair,
            alert_tone="standard",
            language="en",
        ),
        armed=True,
        status="ARMED",
        corridor_id="NDLS-CNB",
    )


def _sample_backups() -> list[CandidateTrain]:
    base = _base_time()
    return [
        CandidateTrain(
            train_number="12004",
            train_name="Lucknow Shatabdi Backup",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=110),  # 22:50
            scheduled_arrival=base + timedelta(hours=3, minutes=5),
            estimated_delay_minutes=0.0,
            boarding_cutoff_minutes=3,
            platform="4",
            platform_verified=True,
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
        CandidateTrain(
            train_number="14123",
            train_name="Late Night Passenger",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=185),  # 00:05
            scheduled_arrival=base + timedelta(hours=5, minutes=10),
            estimated_delay_minutes=5.0,
            boarding_cutoff_minutes=3,
            platform="7",
            platform_verified=False,  # Must NOT be shown as verified platform
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
    ]


def test_freshness_stamps_live_estimated_stale_and_simulation_flag():
    now = _base_time()

    live_obs = TrainObservation(
        train_number="12301",
        observed_at=now - timedelta(minutes=3),
        delay_minutes=5.0,
        source=DataSourceKind.LIVE_FEED,
        source_name="Live Rail Feed",
    )
    f_live = assess_freshness(live_obs, now)
    assert f_live.label == FreshnessLabel.LIVE
    assert f_live.is_stale is False
    assert f_live.is_simulated is False
    assert f_live.age_minutes == 3.0

    est_obs = TrainObservation(
        train_number="12301",
        observed_at=now - timedelta(minutes=8),
        delay_minutes=12.0,
        source=DataSourceKind.SIMULATION_REPLAY,
        source_name="Fog Night Replay",
    )
    f_est = assess_freshness(est_obs, now)
    assert f_est.label == FreshnessLabel.ESTIMATED
    assert f_est.is_stale is False
    assert f_est.is_simulated is True

    stale_obs = TrainObservation(
        train_number="12301",
        observed_at=now - timedelta(minutes=14),
        delay_minutes=12.0,
        source=DataSourceKind.LIVE_FEED,
        source_name="Live Rail Feed",
    )
    f_stale = assess_freshness(stale_obs, now)
    assert f_stale.label == FreshnessLabel.STALE
    assert f_stale.is_stale is True
    assert f_stale.uncertainty_spread_minutes > f_live.uncertainty_spread_minutes


def test_transfer_time_is_traveller_and_platform_aware():
    solo = _ananya_journey(elderly=False, luggage_count=0, wheelchair=False)
    elder_luggage = _ananya_journey(elderly=True, luggage_count=2, wheelchair=False)
    wheelchair = _ananya_journey(elderly=True, luggage_count=1, wheelchair=True)
    same_pf = _ananya_journey(elderly=True, luggage_count=2, leg1_pf="4", leg2_pf="4")

    t_solo = estimate_transfer_time(solo)
    t_elder = estimate_transfer_time(elder_luggage)
    t_wc = estimate_transfer_time(wheelchair)
    t_same = estimate_transfer_time(same_pf)

    # Elder + luggage overbridge range matches ~14-20 min from Slide 06 / 14
    assert 13.0 <= t_elder.min_minutes <= 16.0
    assert 19.0 <= t_elder.max_minutes <= 23.0
    assert t_elder.mode_minutes > t_solo.mode_minutes
    assert t_wc.mode_minutes > t_elder.mode_minutes
    assert t_same.same_platform is True
    assert t_same.mode_minutes < t_elder.mode_minutes


def test_monte_carlo_runs_2000_samples_for_calm_watch_and_act():
    journey = _ananya_journey(elderly=False, luggage_count=0)  # ~6-11.5 min transfer
    now = _base_time()

    # On-time Leg 1 -> CALM (< 15%)
    calm = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=TrainObservation(
            train_number="12301",
            observed_at=now - timedelta(minutes=2),
            delay_minutes=2.0,
            source=DataSourceKind.SIMULATION_REPLAY,
            source_name="Replay",
        ),
        candidates=_sample_backups(),
    )
    assert calm.sample_count == MONTE_CARLO_SAMPLES == 2000
    assert calm.state == RiskState.CALM
    assert calm.p_miss < 0.15
    assert calm.is_simulated is True

    # +13 min delay with ~8.5m transfer vs 22m effective margin -> WATCH (15-50%)
    watch = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=TrainObservation(
            train_number="12301",
            observed_at=now - timedelta(minutes=3),
            delay_minutes=13.0,
            source=DataSourceKind.SIMULATION_REPLAY,
            source_name="Replay",
        ),
        candidates=_sample_backups(),
    )
    assert watch.state == RiskState.WATCH
    assert 0.15 <= watch.p_miss <= 0.50

    # +26 min delay -> ACT (> 50%)
    act = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=TrainObservation(
            train_number="12301",
            observed_at=now - timedelta(minutes=3),
            delay_minutes=26.0,
            source=DataSourceKind.SIMULATION_REPLAY,
            source_name="Replay",
        ),
        candidates=_sample_backups(),
    )
    assert act.state == RiskState.ACT
    assert act.p_miss > 0.50


def test_leg2_delay_can_save_connection():
    journey = _ananya_journey(elderly=True, luggage_count=2)
    now = _base_time()
    leg1 = TrainObservation(
        train_number="12301",
        observed_at=now - timedelta(minutes=2),
        delay_minutes=20.0,
        source=DataSourceKind.LIVE_FEED,
        source_name="Live Rail Feed",
    )

    no_leg2_delay = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=leg1,
        leg2_observation=TrainObservation(
            train_number="12419",
            observed_at=now - timedelta(minutes=2),
            delay_minutes=0.0,
            source=DataSourceKind.LIVE_FEED,
            source_name="Live Rail Feed",
        ),
    )
    with_leg2_delay = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=leg1,
        leg2_observation=TrainObservation(
            train_number="12419",
            observed_at=now - timedelta(minutes=2),
            delay_minutes=22.0,
            source=DataSourceKind.LIVE_FEED,
            source_name="Live Rail Feed",
        ),
    )

    assert with_leg2_delay.p_miss < no_leg2_delay.p_miss
    assert with_leg2_delay.saved_by_leg2_delay_pct > 20.0


def test_stale_data_produces_unknown_and_severe_corridor_escalates_to_act():
    journey = _ananya_journey(elderly=True, luggage_count=2)
    base = _base_time()

    # Feed went silent 14 minutes ago (21:20 in Slide 14) without severe corridor collapse -> UNKNOWN
    stale_obs = TrainObservation(
        train_number="12301",
        observed_at=base + timedelta(minutes=6),  # 21:06
        delay_minutes=2.0,  # Last known looked fine, yet Dhundh MUST NOT say CALM!
        source=DataSourceKind.SIMULATION_REPLAY,
        source_name="Fog Night Replay",
    )
    at_2120 = base + timedelta(minutes=20)
    unknown_res = evaluate_connection_risk(
        journey=journey,
        evaluated_at=at_2120,
        leg1_observation=stale_obs,
        candidates=_sample_backups(),
    )
    assert unknown_res.leg1_freshness.is_stale is True
    assert unknown_res.state == RiskState.UNKNOWN

    # At 21:30, feed is still silent AND two trains ahead on corridor are 40+ min late -> ACT
    at_2130 = base + timedelta(minutes=30)
    stale_late_obs = TrainObservation(
        train_number="12301",
        observed_at=base + timedelta(minutes=6),
        delay_minutes=14.0,
        source=DataSourceKind.SIMULATION_REPLAY,
        source_name="Fog Night Replay",
    )
    corridor = [
        CorridorTrainObservation(
            train_number="12305",
            train_name="Kolkata Rajdhani",
            corridor_id="NDLS-CNB",
            delay_minutes=46.0,
            observed_at=at_2130 - timedelta(minutes=4),
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
        CorridorTrainObservation(
            train_number="12560",
            train_name="Shiv Ganga Exp",
            corridor_id="NDLS-CNB",
            delay_minutes=52.0,
            observed_at=at_2130 - timedelta(minutes=3),
            source=DataSourceKind.SIMULATION_REPLAY,
        ),
    ]
    act_res = evaluate_connection_risk(
        journey=journey,
        evaluated_at=at_2130,
        leg1_observation=stale_late_obs,
        corridor_observations=corridor,
        candidates=_sample_backups(),
    )
    assert act_res.fog.severity == FogSeverity.SEVERE
    assert act_res.state == RiskState.ACT
    assert act_res.p_miss >= 0.65
    assert act_res.alternatives[0].train_number == "12004"


def test_hysteresis_and_deduplication_prevent_duplicate_notifications():
    traveller = TravellerProfile(elderly=True, luggage_count=2)

    # Initial CALM -> no notification
    calm = evaluate_alert_policy(
        journey_id="j-1",
        state=RiskState.CALM,
        p_miss=0.05,
        traveller=traveller,
        lead_time_minutes=60.0,
    )
    assert calm.should_notify is False

    # Transition to WATCH -> notify
    watch_1 = evaluate_alert_policy(
        journey_id="j-1",
        state=RiskState.WATCH,
        p_miss=0.32,
        traveller=traveller,
        lead_time_minutes=45.0,
        previous=PreviousAlertSnapshot(last_state=RiskState.CALM, last_alerted_p_miss=0.05),
    )
    assert watch_1.should_notify is True

    # Identical retry / same dedup key -> suppressed
    watch_dup = evaluate_alert_policy(
        journey_id="j-1",
        state=RiskState.WATCH,
        p_miss=0.32,
        traveller=traveller,
        lead_time_minutes=44.0,
        previous=PreviousAlertSnapshot(
            last_state=RiskState.WATCH,
            last_alerted_p_miss=0.32,
            last_dedup_key=watch_1.dedup_key,
        ),
    )
    assert watch_dup.should_notify is False

    # Minor +6% fluctuation within WATCH (< 15-pt jump) -> suppressed by hysteresis
    watch_minor = evaluate_alert_policy(
        journey_id="j-1",
        state=RiskState.WATCH,
        p_miss=0.38,
        traveller=traveller,
        lead_time_minutes=40.0,
        previous=PreviousAlertSnapshot(
            last_state=RiskState.WATCH,
            last_alerted_p_miss=0.32,
            last_dedup_key=watch_1.dedup_key,
        ),
    )
    assert watch_minor.should_notify is False

    # Large >= 15-pt jump -> notifies
    act_jump = evaluate_alert_policy(
        journey_id="j-1",
        state=RiskState.ACT,
        p_miss=0.68,
        traveller=traveller,
        lead_time_minutes=40.0,
        previous=PreviousAlertSnapshot(
            last_state=RiskState.WATCH,
            last_alerted_p_miss=0.32,
            last_dedup_key=watch_1.dedup_key,
        ),
        recommended_backup_train="12004",
    )
    assert act_jump.should_notify is True


def test_alternative_trains_rank_and_gate_unverified_platforms():
    journey = _ananya_journey(elderly=True, luggage_count=2)
    now = _base_time()
    res = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=TrainObservation(
            train_number="12301",
            observed_at=now - timedelta(minutes=2),
            delay_minutes=25.0,
            source=DataSourceKind.SIMULATION_REPLAY,
            source_name="Replay",
        ),
        candidates=_sample_backups(),
    )

    assert len(res.alternatives) == 2
    first, second = res.alternatives
    assert first.train_number == "12004"
    assert first.platform_verified is True
    assert first.platform == "4"
    assert second.train_number == "14123"
    assert second.platform_verified is False
    assert second.platform is None
    assert "unverified" in second.platform_display.lower()


def test_platform_change_recalculates_transfer_and_triggers_alert():
    # Start on same verified platform (PF 4 -> PF 4)
    journey = _ananya_journey(elderly=True, luggage_count=2, leg1_pf="4", leg2_pf="4")
    now = _base_time()
    obs = TrainObservation(
        train_number="12301",
        observed_at=now - timedelta(minutes=2),
        delay_minutes=12.0,
        source=DataSourceKind.LIVE_FEED,
        source_name="Live Rail Feed",
    )

    same_pf_res = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=obs,
    )
    changed_pf_res = evaluate_connection_risk(
        journey=journey,
        evaluated_at=now,
        leg1_observation=obs,
        leg2_platform_override="9",
        leg2_platform_verified_override=True,
        force_platform_alert=True,
    )

    assert changed_pf_res.transfer.mode_minutes > same_pf_res.transfer.mode_minutes
    assert changed_pf_res.p_miss > same_pf_res.p_miss
    assert changed_pf_res.alert_decision.should_notify is True


def test_what_if_simulator_uses_same_engine_and_reflects_changes():
    journey = _ananya_journey(elderly=True, luggage_count=2)
    now = _base_time()

    low_delay = run_what_if_simulation(
        journey=journey,
        evaluated_at=now,
        leg1_delay_minutes=2.0,
        leg2_delay_minutes=0.0,
        transfer_adjustment_minutes=0.0,
        observation_age_minutes=2.0,
        candidates=_sample_backups(),
    )
    high_delay = run_what_if_simulation(
        journey=journey,
        evaluated_at=now,
        leg1_delay_minutes=25.0,
        leg2_delay_minutes=0.0,
        transfer_adjustment_minutes=3.0,
        observation_age_minutes=2.0,
        candidates=_sample_backups(),
    )
    stale_sim = run_what_if_simulation(
        journey=journey,
        evaluated_at=now,
        leg1_delay_minutes=5.0,
        observation_age_minutes=16.0,
    )

    assert low_delay.data_label == "What-If Simulation"
    assert low_delay.is_simulated is True
    assert low_delay.p_miss < high_delay.p_miss
    assert high_delay.state == RiskState.ACT
    assert stale_sim.state == RiskState.UNKNOWN


def test_elderly_traveller_gets_earlier_act_threshold_and_missing_obs_is_unknown():
    now = _base_time()
    elder_journey = _ananya_journey(elderly=True, luggage_count=1)
    standard_journey = _ananya_journey(elderly=False, luggage_count=1)

    # Missing Leg 1 observation -> UNKNOWN
    missing = evaluate_connection_risk(
        journey=elder_journey,
        evaluated_at=now,
        leg1_observation=None,
    )
    assert missing.state == RiskState.UNKNOWN
    assert missing.leg1_freshness.is_stale is True

    # Elderly ACT threshold is lower (0.42) than standard (0.50)
    from backend.core import assess_freshness, classify_risk_state

    fresh = assess_freshness(
        TrainObservation(
            train_number="12301",
            observed_at=now - timedelta(minutes=2),
            delay_minutes=15.0,
            source=DataSourceKind.LIVE_FEED,
            source_name="Live Feed",
        ),
        now,
    )
    elder_state = classify_risk_state(
        0.46, fresh, FogSeverity.MODERATE, elder_journey.traveller, True
    )
    std_state = classify_risk_state(
        0.46, fresh, FogSeverity.MODERATE, standard_journey.traveller, True
    )
    assert elder_state == RiskState.ACT
    assert std_state == RiskState.WATCH


def test_walking_speed_fog_override_and_decision_explanation():
    from backend.core import build_decision_explanation

    slow_j = _ananya_journey(elderly=False, luggage_count=0)
    slow_j = Journey(
        **{
            **slow_j.__dict__,
            "traveller": TravellerProfile(walking_speed="slow"),
        }
    )
    brisk_j = Journey(
        **{
            **slow_j.__dict__,
            "traveller": TravellerProfile(walking_speed="brisk"),
        }
    )
    assert estimate_transfer_time(slow_j).mode_minutes > estimate_transfer_time(brisk_j).mode_minutes

    now = _base_time()
    severe_sim = run_what_if_simulation(
        journey=slow_j,
        evaluated_at=now,
        leg1_delay_minutes=12.0,
        observation_age_minutes=8.0,
        fog_severity_override=FogSeverity.SEVERE,
    )
    clear_sim = run_what_if_simulation(
        journey=slow_j,
        evaluated_at=now,
        leg1_delay_minutes=12.0,
        observation_age_minutes=8.0,
        fog_severity_override=FogSeverity.CLEAR,
    )
    assert severe_sim.fog.severity == FogSeverity.SEVERE
    assert severe_sim.p_miss >= clear_sim.p_miss

    expl = build_decision_explanation(slow_j, severe_sim)
    assert "narrative" in expl
    assert "SEVERE FOG" in expl["fog_influence"]
    assert "Monte Carlo" in expl["narrative"]

