"""Replay engine executing scripted fog-night steps through the real ingest pipeline."""

from __future__ import annotations

from typing import Any

from backend.adapters.contracts import DhundhRuntime
from backend.lambdas.ingest import handle_ingest

from .scenarios import SCENARIOS, ReplayScenario


def start_replay_scenario(
    runtime: DhundhRuntime,
    scenario_id: str = "ananya_winter_fog",
    journey_id: str | None = None,
) -> dict[str, Any]:
    """Create and arm a replay journey with candidates, clearing stale prior state if re-run."""
    if scenario_id not in SCENARIOS:
        raise KeyError(f"Unknown replay scenario '{scenario_id}'")

    scenario: ReplayScenario = (
        SCENARIOS[scenario_id](journey_id)
        if journey_id
        else SCENARIOS[scenario_id]()
    )
    jid = scenario.journey.journey_id

    runtime.reset_journey_runtime_state(jid, scenario.journey.corridor_id)
    runtime.save_journey(scenario.journey)
    runtime.put_candidates(jid, scenario.candidates)
    runtime.create_schedule(jid, interval_seconds=60, max_retries=0)

    # Run step 0 immediately so dashboard opens with initial live/replay assessment
    first_result = run_replay_step(runtime, scenario_id, jid, 0)
    return {
        "scenario_id": scenario_id,
        "journey_id": jid,
        "title": scenario.title,
        "subtitle": scenario.subtitle,
        "total_steps": len(scenario.steps),
        "is_simulated": True,
        "initial_step": first_result,
    }


def run_replay_step(
    runtime: DhundhRuntime,
    scenario_id: str,
    journey_id: str,
    step_index: int,
) -> dict[str, Any]:
    """Inject a single replay step through handle_ingest -> risk_engine -> EventBridge -> notifier."""
    if scenario_id not in SCENARIOS:
        raise KeyError(f"Unknown replay scenario '{scenario_id}'")

    scenario: ReplayScenario = SCENARIOS[scenario_id](journey_id)
    if step_index < 0 or step_index >= len(scenario.steps):
        raise IndexError(
            f"step_index {step_index} out of range (0..{len(scenario.steps) - 1})"
        )

    step = scenario.steps[step_index]
    result = handle_ingest(runtime, step.ingest_payload, trigger_risk_check=True)
    notifications = runtime.list_notifications(journey_id)

    return {
        "scenario_id": scenario_id,
        "journey_id": journey_id,
        "step_index": step.step_index,
        "label": step.label,
        "clock_label": step.clock_label,
        "description": step.description,
        "is_simulated": True,
        "assessment": result["assessment"],
        "notifications_count": len(notifications),
    }


def run_full_replay(
    runtime: DhundhRuntime,
    scenario_id: str = "ananya_winter_fog",
    journey_id: str | None = None,
) -> dict[str, Any]:
    """Run all steps of a replay scenario and compare Dhundh against a naive delay threshold."""
    if scenario_id not in SCENARIOS:
        raise KeyError(f"Unknown replay scenario '{scenario_id}'")

    scenario: ReplayScenario = (
        SCENARIOS[scenario_id](journey_id)
        if journey_id
        else SCENARIOS[scenario_id]()
    )
    jid = scenario.journey.journey_id

    runtime.reset_journey_runtime_state(jid, scenario.journey.corridor_id)
    runtime.save_journey(scenario.journey)
    runtime.put_candidates(jid, scenario.candidates)
    runtime.create_schedule(jid, interval_seconds=60, max_retries=0)

    timeline: list[dict[str, Any]] = []
    naive_alerts = 0
    naive_blind_spots = 0

    for step in scenario.steps:
        step_res = run_replay_step(runtime, scenario_id, jid, step.step_index)
        timeline.append(step_res)

        # Measure naive rule ("alert if Leg 1 delay > 15 min") on the exact same observation
        obs1 = step.ingest_payload.get("leg1_observation")
        assessment = step_res["assessment"]
        is_stale = assessment["leg1_freshness"]["is_stale"]
        if obs1 and float(obs1["delay_minutes"]) > 15.0:
            naive_alerts += 1
        elif is_stale and assessment["state"] in {"UNKNOWN", "ACT"}:
            naive_blind_spots += 1

    notifications = runtime.list_notifications(jid)
    first_actionable = next(
        (t for t in timeline if t["assessment"]["state"] in {"WATCH", "ACT"}),
        None,
    )
    leg2_dep = scenario.journey.leg2.scheduled_departure
    dhundh_lead_min = (
        round(
            (
                leg2_dep
                - scenario.steps[first_actionable["step_index"]].evaluated_at
            ).total_seconds()
            / 60.0,
            1,
        )
        if first_actionable
        else 0.0
    )

    return {
        "scenario_id": scenario_id,
        "journey_id": jid,
        "title": scenario.title,
        "is_simulated": True,
        "timeline": timeline,
        "notifications": notifications,
        "benchmark_comparison": {
            "dhundh_notifications_sent": len(notifications),
            "dhundh_first_warning_lead_minutes": dhundh_lead_min,
            "naive_rule_description": "Alert only if Leg 1 delay > 15 min",
            "naive_alerts_triggered": naive_alerts,
            "naive_stale_blind_spots": naive_blind_spots,
        },
    }
