"""Phase 2 integration tests covering FastAPI, local DynamoDB/EventBridge/SNS, and replay."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from backend.adapters.local_runtime import LocalDhundhRuntime
from backend.api.app import create_app
from backend.core import RiskState

IST = timezone(timedelta(hours=5, minutes=30))


def test_ingestion_requires_authentication_in_production(tmp_path: Path, monkeypatch) -> None:
    client = _make_client(tmp_path)
    monkeypatch.setenv("DHUNDH_BACKEND_MODE", "aws")
    monkeypatch.delenv("RAILMIST_INGEST_API_KEY", raising=False)

    response = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-auth-test",
            "evaluated_at": "2026-12-18T21:00:00+05:30",
        },
    )

    assert response.status_code == 503


def test_ingestion_rejects_wrong_key_in_production(tmp_path: Path, monkeypatch) -> None:
    client = _make_client(tmp_path)
    monkeypatch.setenv("DHUNDH_BACKEND_MODE", "aws")
    monkeypatch.setenv("RAILMIST_INGEST_API_KEY", "expected-secret")

    response = client.post(
        "/api/ingest/observation",
        headers={"x-railmist-ingest-key": "wrong-secret"},
        json={
            "journey_id": "j-auth-test",
            "evaluated_at": "2026-12-18T21:00:00+05:30",
        },
    )

    assert response.status_code == 401


def test_aws_auth_fails_closed_without_cognito_configuration(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("DHUNDH_BACKEND_MODE", "aws")
    monkeypatch.setenv("RAILMIST_AUTH_ENABLED", "true")
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    for name in (
        "TRIPS_TABLE",
        "OBSERVATIONS_TABLE",
        "ALERT_STATE_TABLE",
        "NOTIFICATIONS_TABLE",
        "HISTORY_TABLE",
        "ASSESSMENT_HISTORY_TABLE",
        "EVENT_BUS_NAME",
    ):
        monkeypatch.setenv(name, f"testing-{name.lower()}")
    monkeypatch.delenv("DHUNDH_COGNITO_USER_POOL_ID", raising=False)
    monkeypatch.delenv("DHUNDH_COGNITO_CLIENT_ID", raising=False)
    client = _make_client(tmp_path)

    response = client.get("/health")

    assert response.status_code == 503


def test_user_cannot_access_another_users_journey(tmp_path: Path, monkeypatch) -> None:
    import backend.api.app as app_module
    from backend.adapters.local_runtime import LocalDhundhRuntime

    runtime = LocalDhundhRuntime(db_path=tmp_path / "ownership.db")
    monkeypatch.setattr(app_module, "create_runtime", lambda db_path=None: runtime)
    monkeypatch.setenv("RAILMIST_AUTH_ENABLED", "true")
    monkeypatch.setenv("DHUNDH_BACKEND_MODE", "aws")
    monkeypatch.setattr(
        app_module,
        "_verify_cognito_token",
        lambda request: {"sub": request.headers["authorization"].split()[-1]},
    )

    client = TestClient(app_module.create_app())
    payload = _sample_journey_payload("j-owned-01")
    created = client.post(
        "/api/journeys",
        headers={"authorization": "Bearer user-a"},
        json=payload,
    )
    assert created.status_code == 201

    own = client.get(
        "/api/journeys/j-owned-01",
        headers={"authorization": "Bearer user-a"},
    )
    assert own.status_code == 200

    forbidden = client.get(
        "/api/journeys/j-owned-01",
        headers={"authorization": "Bearer user-b"},
    )
    assert forbidden.status_code == 403

    listed = client.get(
        "/api/journeys",
        headers={"authorization": "Bearer user-b"},
    ).json()["journeys"]
    assert listed == []


def test_python_contract_endpoints_and_walking_speed(tmp_path: Path) -> None:
    client = _make_client(tmp_path)
    create_resp = client.post("/api/journeys", json=_sample_journey_payload("j-contract-01"))
    assert create_resp.status_code == 201

    update_resp = client.patch(
        "/api/journeys/j-contract-01",
        json={"title": "Contract Updated", "boarding_cutoff_minutes": 5},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["journey"]["title"] == "Contract Updated"

    detail = client.get("/api/journeys/j-contract-01")
    assert detail.status_code == 200
    assert "decision_explanation" in detail.json()
    assert "assessment_history" in detail.json()

    profile = dict(_sample_journey_payload()["traveller"])
    profile["walking_speed"] = "slow"
    profile_resp = client.patch("/api/journeys/j-contract-01/profile", json=profile)
    assert profile_resp.status_code == 200
    assert profile_resp.json()["journey"]["traveller"]["walking_speed"] == "slow"

    assessments = client.get("/api/journeys/j-contract-01/assessments")
    assert assessments.status_code == 200
    assert assessments.json()["journey_id"] == "j-contract-01"

    providers = client.get("/api/providers")
    assert providers.status_code == 200
    assert providers.json()["active_mode"] in {"LIVE_FEED", "SIMULATION_AND_MANUAL"}


def test_transfer_walking_speed_matches_typescript() -> None:
    from backend.core.models import (
        Journey,
        StationLayout,
        TrainLeg,
        TravellerProfile,
    )
    from backend.core.transfer import estimate_transfer_time

    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)
    journey = Journey(
        journey_id="j-parity",
        title="Parity",
        leg1=TrainLeg(
            train_number="12301",
            train_name="Leg One",
            origin_station="NDLS",
            destination_station="CNB",
            scheduled_departure=base - timedelta(hours=4),
            scheduled_arrival=base,
            platform="4",
            platform_verified=True,
        ),
        leg2=TrainLeg(
            train_number="12419",
            train_name="Leg Two",
            origin_station="CNB",
            destination_station="LKO",
            scheduled_departure=base + timedelta(minutes=25),
            scheduled_arrival=base + timedelta(hours=3),
            platform="9",
            platform_verified=True,
        ),
        junction_station="CNB",
        station_layout=StationLayout.MAJOR_JUNCTION_OVERBRIDGE,
        boarding_cutoff_minutes=3,
        traveller=TravellerProfile(walking_speed="slow"),
        armed=False,
        status="DRAFT",
        corridor_id="NDLS-CNB",
        created_at=base,
    )
    python_result = estimate_transfer_time(journey)

    node_script = """
import { estimateTransferTime } from './server/core/transfer.ts';
const journey = JSON.parse(process.argv[1]);
const result = estimateTransferTime(journey);
process.stdout.write(JSON.stringify(result));
"""
    ts_journey = {
        "journey_id": "j-parity",
        "title": "Parity",
        "leg1": {
            "train_number": "12301",
            "train_name": "Leg One",
            "origin_station": "NDLS",
            "destination_station": "CNB",
            "scheduled_departure": (base - timedelta(hours=4)).isoformat(),
            "scheduled_arrival": base.isoformat(),
            "platform": "4",
            "platform_verified": True,
        },
        "leg2": {
            "train_number": "12419",
            "train_name": "Leg Two",
            "origin_station": "CNB",
            "destination_station": "LKO",
            "scheduled_departure": (base + timedelta(minutes=25)).isoformat(),
            "scheduled_arrival": (base + timedelta(hours=3)).isoformat(),
            "platform": "9",
            "platform_verified": True,
        },
        "junction_station": "CNB",
        "station_layout": "major_junction_overbridge",
        "boarding_cutoff_minutes": 3,
        "traveller": {"walking_speed": "slow"},
        "armed": False,
        "status": "DRAFT",
        "corridor_id": "NDLS-CNB",
        "created_at": base.isoformat(),
    }
    completed = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", node_script, json.dumps(ts_journey)],
        cwd=Path(__file__).resolve().parents[2],
        check=True,
        capture_output=True,
        text=True,
    )
    ts_result = json.loads(completed.stdout)

    assert ts_result["min_minutes"] == python_result.min_minutes
    assert ts_result["mode_minutes"] == python_result.mode_minutes
    assert ts_result["max_minutes"] == python_result.max_minutes


def test_shared_transfer_fixture_covers_all_walking_speeds() -> None:
    fixture_path = Path(__file__).parent / "fixtures" / "cross_runtime_transfer.json"
    fixtures = json.loads(fixture_path.read_text())
    assert {item["walking_speed"] for item in fixtures} == {"slow", "normal", "brisk"}


def _make_client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "test_dhundh.db"
    app = create_app(db_path=db_file)
    return TestClient(app)


def _sample_journey_payload(journey_id: str = "j-test-01") -> dict:
    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)
    return {
        "journey_id": journey_id,
        "title": "Winter Break Test Trip",
        "leg1": {
            "train_number": "12301",
            "train_name": "Howrah Rajdhani",
            "origin_station": "NDLS",
            "destination_station": "CNB",
            "scheduled_departure": (base - timedelta(hours=4)).isoformat(),
            "scheduled_arrival": (base + timedelta(minutes=40)).isoformat(),
            "platform": "4",
            "platform_verified": True,
        },
        "leg2": {
            "train_number": "12419",
            "train_name": "Gomti Express",
            "origin_station": "CNB",
            "destination_station": "LKO",
            "scheduled_departure": (base + timedelta(minutes=65)).isoformat(),
            "scheduled_arrival": (base + timedelta(hours=2, minutes=30)).isoformat(),
            "platform": "4",
            "platform_verified": True,
        },
        "junction_station": "CNB",
        "station_layout": "major_junction_overbridge",
        "boarding_cutoff_minutes": 3,
        "corridor_id": "NDLS-CNB",
        "traveller": {
            "elderly": True,
            "luggage_count": 2,
            "heavy_luggage": True,
            "wheelchair": False,
            "alert_tone": "standard",
            "language": "en",
            "early_threshold_enabled": True,
        },
        "candidates": [
            {
                "train_number": "12004",
                "train_name": "Lucknow Shatabdi Backup",
                "origin_station": "CNB",
                "destination_station": "LKO",
                "scheduled_departure": (base + timedelta(minutes=110)).isoformat(),
                "scheduled_arrival": (base + timedelta(hours=3, minutes=5)).isoformat(),
                "estimated_delay_minutes": 0.0,
                "boarding_cutoff_minutes": 3,
                "platform": "4",
                "platform_verified": True,
                "source": "SIMULATION_REPLAY",
            },
            {
                "train_number": "14123",
                "train_name": "Late Night Passenger",
                "origin_station": "CNB",
                "destination_station": "LKO",
                "scheduled_departure": (base + timedelta(minutes=185)).isoformat(),
                "scheduled_arrival": (base + timedelta(hours=5, minutes=10)).isoformat(),
                "estimated_delay_minutes": 5.0,
                "boarding_cutoff_minutes": 3,
                "platform": "9",
                "platform_verified": False,
                "source": "SIMULATION_REPLAY",
            },
        ],
    }


def test_complete_end_to_end_journey_workflow(tmp_path: Path):
    client = _make_client(tmp_path)
    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)

    # Health check confirms local mode and not claiming live AWS
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["aws_live"] is False
    assert health.json()["runtime_mode"] == "local_sqlite_emulator"

    # 1. Enter two trains
    create_resp = client.post("/api/journeys", json=_sample_journey_payload())
    assert create_resp.status_code == 201
    assert create_resp.json()["journey"]["journey_id"] == "j-test-01"

    # 2. Arm monitoring -> creates EventBridge schedule (retries=0)
    arm_resp = client.post("/api/journeys/j-test-01/arm")
    assert arm_resp.status_code == 200
    assert arm_resp.json()["journey"]["armed"] is True
    assert arm_resp.json()["schedule"]["max_retries"] == 0

    # 3 & 4. Ingest fresh CALM observation -> no notification yet
    calm_resp = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-test-01",
            "evaluated_at": base.isoformat(),
            "leg1_observation": {
                "train_number": "12301",
                "observed_at": (base - timedelta(minutes=2)).isoformat(),
                "delay_minutes": 2.0,
                "source": "SIMULATION_REPLAY",
                "source_name": "Test Sim",
            },
        },
    )
    assert calm_resp.status_code == 200
    assert calm_resp.json()["assessment"]["state"] == "CALM"
    assert calm_resp.json()["assessment"]["sample_count"] == 2000

    # 5 & 6. Ingest high delay -> ACT + SNS notification
    t_act = base + timedelta(minutes=10)
    act_resp = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-test-01",
            "evaluated_at": t_act.isoformat(),
            "leg1_observation": {
                "train_number": "12301",
                "observed_at": (t_act - timedelta(minutes=2)).isoformat(),
                "delay_minutes": 25.0,
                "source": "SIMULATION_REPLAY",
                "source_name": "Test Sim",
            },
        },
    )
    assert act_resp.status_code == 200
    assert act_resp.json()["assessment"]["state"] == "ACT"

    notifs = client.get("/api/journeys/j-test-01/notifications").json()
    assert len(notifs["notifications"]) == 1
    assert notifs["notifications"][0]["delivery_mode"] == "LOCAL_SNS_RUNTIME"
    assert len(notifs["event_bus_log"]) >= 1

    # 10. Duplicate retry check -> suppressed, still only 1 notification!
    dup_resp = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-test-01",
            "evaluated_at": (t_act + timedelta(minutes=1)).isoformat(),
            "leg1_observation": {
                "train_number": "12301",
                "observed_at": (t_act - timedelta(minutes=1)).isoformat(),
                "delay_minutes": 25.0,
                "source": "SIMULATION_REPLAY",
                "source_name": "Test Sim",
            },
        },
    )
    assert dup_resp.status_code == 200
    notifs_after = client.get("/api/journeys/j-test-01/notifications").json()
    assert len(notifs_after["notifications"]) == 1

    # 7. Alternative trains ranked with verified platform gating
    alts = client.get("/api/journeys/j-test-01/alternatives").json()
    assert alts["alternatives"][0]["train_number"] == "12004"
    assert alts["alternatives"][0]["platform"] == "4"
    assert alts["alternatives"][1]["platform"] is None
    assert alts["alternatives"][1]["platform_verified"] is False

    # 8. What-If simulation does not mutate active state
    what_if = client.post(
        "/api/journeys/j-test-01/what-if",
        json={
            "leg1_delay_minutes": 2.0,
            "leg2_delay_minutes": 0.0,
            "transfer_adjustment_minutes": 0.0,
            "observation_age_minutes": 2.0,
        },
    ).json()
    assert what_if["simulated"]["state"] == "CALM"
    assert what_if["simulated"]["data_label"] == "What-If Simulation"
    current = client.get("/api/journeys/j-test-01").json()
    assert current["latest_assessment"]["state"] == "ACT"

    # Fog Intelligence endpoint returns Monte Carlo age-uncertainty curve
    fog_intel = client.get("/api/journeys/j-test-01/fog-intelligence").json()
    assert len(fog_intel["age_uncertainty_curve"]) == 6
    assert fog_intel["age_uncertainty_curve"][-1]["uncertainty_spread_minutes"] > fog_intel["age_uncertainty_curve"][0]["uncertainty_spread_minutes"]

    # Disarm deletes EventBridge schedule & archives to Journey History
    disarm = client.post(
        "/api/journeys/j-test-01/disarm",
        json={"outcome": "TOOK_BACKUP", "took_backup_train": "12004"},
    )
    assert disarm.status_code == 200
    assert disarm.json()["schedule_deleted"] is True
    history = client.get("/api/history").json()
    assert len(history["history"]) == 1
    assert history["history"][0]["took_backup_train"] == "12004"


def test_stale_observation_produces_unknown_via_api(tmp_path: Path):
    client = _make_client(tmp_path)
    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)
    client.post("/api/journeys", json=_sample_journey_payload("j-stale-01"))
    client.post("/api/journeys/j-stale-01/arm")

    # Observation is 15 minutes old with small delay -> must become UNKNOWN, never CALM
    resp = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-stale-01",
            "evaluated_at": (base + timedelta(minutes=15)).isoformat(),
            "leg1_observation": {
                "train_number": "12301",
                "observed_at": base.isoformat(),
                "delay_minutes": 3.0,
                "source": "SIMULATION_REPLAY",
                "source_name": "Test Sim",
            },
        },
    )
    assert resp.status_code == 200
    assert resp.json()["assessment"]["state"] == "UNKNOWN"
    assert resp.json()["assessment"]["leg1_freshness"]["is_stale"] is True


def test_platform_change_assistant_recalculates_and_notifies(tmp_path: Path):
    client = _make_client(tmp_path)
    base = datetime(2026, 12, 18, 21, 0, tzinfo=IST)
    client.post("/api/journeys", json=_sample_journey_payload("j-pf-01"))
    client.post("/api/journeys/j-pf-01/arm")

    # Same platform (PF 4 -> PF 4) with +10m delay -> low/watch risk
    ingest_res = client.post(
        "/api/ingest/observation",
        json={
            "journey_id": "j-pf-01",
            "evaluated_at": base.isoformat(),
            "leg1_observation": {
                "train_number": "12301",
                "observed_at": (base - timedelta(minutes=2)).isoformat(),
                "delay_minutes": 10.0,
                "source": "SIMULATION_REPLAY",
                "source_name": "Test Sim",
                "platform": "4",
                "platform_verified": True,
            },
        },
    ).json()
    same_pf_p_miss = ingest_res["assessment"]["p_miss"]

    # Platform changes to PF 9 (requires overbridge)
    pf_res = client.post(
        "/api/journeys/j-pf-01/platform-change",
        json={
            "leg": "leg2",
            "platform": "9",
            "verified": True,
            "evaluated_at": (base + timedelta(minutes=1)).isoformat(),
        },
    )
    assert pf_res.status_code == 200
    assert pf_res.json()["assessment"]["p_miss"] > same_pf_p_miss
    notifs = client.get("/api/journeys/j-pf-01/notifications").json()["notifications"]
    assert len(notifs) >= 1


def test_ananya_fog_night_full_replay_and_benchmark(tmp_path: Path):
    client = _make_client(tmp_path)
    scenarios = client.get("/api/replay/scenarios").json()["scenarios"]
    assert any(s["scenario_id"] == "ananya_winter_fog" for s in scenarios)

    replay = client.post("/api/replay/ananya_winter_fog/run-all")
    assert replay.status_code == 200
    data = replay.json()
    assert data["is_simulated"] is True

    states = [step["assessment"]["state"] for step in data["timeline"]]
    # Step 0: CALM, Step 1: WATCH, Step 2: UNKNOWN (stale), Step 3: ACT, Step 4: ACT (deduped)
    assert states == ["CALM", "WATCH", "UNKNOWN", "ACT", "ACT"]

    # Step 4 deduplication kept notifications <= 3 (WATCH, UNKNOWN, ACT — never repeated at step 4)
    assert data["benchmark_comparison"]["dhundh_notifications_sent"] == 3
    assert data["benchmark_comparison"]["naive_stale_blind_spots"] >= 1
    assert data["timeline"][3]["assessment"]["alternatives"][0]["train_number"] == "12004"


def test_conditional_write_and_ttl_enforcement(tmp_path: Path):
    runtime = LocalDhundhRuntime(db_path=tmp_path / "cond.db")
    now = datetime(2026, 12, 18, 21, 0, tzinfo=IST)

    # First conditional write succeeds at version 0
    ok1 = runtime.conditional_put_alert_state(
        journey_id="j-cond",
        expected_version=0,
        new_state=RiskState.WATCH,
        p_miss=0.35,
        dedup_key="j-cond:WATCH:none:35",
        alert_at=now,
    )
    assert ok1 is True

    # Stale expected_version=0 race fails
    race_fail = runtime.conditional_put_alert_state(
        journey_id="j-cond",
        expected_version=0,
        new_state=RiskState.WATCH,
        p_miss=0.35,
        dedup_key="j-cond:WATCH:other:35",
        alert_at=now,
    )
    assert race_fail is False

    # Same dedup_key at expected_version=1 fails
    dup_fail = runtime.conditional_put_alert_state(
        journey_id="j-cond",
        expected_version=1,
        new_state=RiskState.WATCH,
        p_miss=0.35,
        dedup_key="j-cond:WATCH:none:35",
        alert_at=now,
    )
    assert dup_fail is False

    # New state/dedup_key at expected_version=1 succeeds
    ok2 = runtime.conditional_put_alert_state(
        journey_id="j-cond",
        expected_version=1,
        new_state=RiskState.ACT,
        p_miss=0.72,
        dedup_key="j-cond:ACT:12004:70",
        alert_at=now + timedelta(minutes=5),
    )
    assert ok2 is True

    # TTL enforcement on observations
    from backend.core import DataSourceKind, TrainObservation

    obs = TrainObservation(
        train_number="12301",
        observed_at=now,
        delay_minutes=10.0,
        source=DataSourceKind.SIMULATION_REPLAY,
        source_name="TTL Test",
    )
    runtime.put_observation("j-ttl", "leg1", obs, ttl_seconds=60)
    assert runtime.get_latest_observation("j-ttl", "leg1", now_epoch=int(now.timestamp()) + 30) is not None
    assert runtime.get_latest_observation("j-ttl", "leg1", now_epoch=int(now.timestamp()) + 61) is None
    runtime.close()


def test_hindi_profile_and_invalid_journey_rejected(tmp_path: Path):
    client = _make_client(tmp_path)
    bad = _sample_journey_payload("j-bad")
    bad["leg2"]["scheduled_departure"] = bad["leg1"]["scheduled_departure"]
    bad_resp = client.post("/api/journeys", json=bad)
    assert bad_resp.status_code == 400

    client.post("/api/journeys", json=_sample_journey_payload("j-hi"))
    client.post("/api/journeys/j-hi/arm")
    prof_resp = client.patch(
        "/api/journeys/j-hi/profile",
        json={
            "elderly": True,
            "luggage_count": 2,
            "heavy_luggage": True,
            "wheelchair": False,
            "alert_tone": "early",
            "language": "hi",
            "early_threshold_enabled": True,
            "custom_act_threshold": 0.40,
            "sns_sms": "+919999999999",
            "sns_push_enabled": True,
        },
    )
    assert prof_resp.status_code == 200
    assert prof_resp.json()["journey"]["traveller"]["language"] == "hi"
    assert prof_resp.json()["assessment"]["alert_decision"]["act_threshold_used"] == 0.40
