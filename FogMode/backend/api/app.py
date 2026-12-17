"""FastAPI backend for Dhundh - Fog Mode."""

from __future__ import annotations

import logging
import os
import uuid
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.adapters.contracts import DhundhRuntime
from backend.adapters.factory import create_runtime
from backend.adapters.serialization import assessment_to_dict, journey_to_dict
from backend.core import (
    CandidateTrain,
    Journey,
    TrainLeg,
    TravellerProfile,
    build_decision_explanation,
    build_decision_explanation_from_dict,
    run_what_if_simulation,
)
from backend.lambdas.ingest import handle_ingest
from backend.lambdas.pipeline import wire_runtime_handlers
from backend.lambdas.risk_engine import handle_risk_evaluation
from backend.providers import get_provider_registry_summary
from backend.replay.engine import run_full_replay, run_replay_step, start_replay_scenario
from backend.replay.scenarios import list_scenarios_metadata

from .schemas import (
    CandidateTrainIn,
    CreateJourneyRequest,
    DisarmJourneyRequest,
    IngestObservationRequest,
    PlatformChangeRequest,
    ReplayStepRequest,
    TravellerProfileIn,
    UpdateJourneyRequest,
    WhatIfRequest,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("dhundh.api")


def _to_traveller(inp: TravellerProfileIn) -> TravellerProfile:
    return TravellerProfile(
        elderly=inp.elderly,
        luggage_count=inp.luggage_count,
        heavy_luggage=inp.heavy_luggage,
        wheelchair=inp.wheelchair,
        walking_speed=inp.walking_speed,
        alert_tone=inp.alert_tone,
        language=inp.language,
        early_threshold_enabled=inp.early_threshold_enabled,
        custom_act_threshold=inp.custom_act_threshold,
        sns_sms=inp.sns_sms,
        sns_email=inp.sns_email,
        sns_push_enabled=inp.sns_push_enabled,
    )


def _to_candidate(inp: CandidateTrainIn) -> CandidateTrain:
    return CandidateTrain(
        train_number=inp.train_number,
        train_name=inp.train_name,
        origin_station=inp.origin_station,
        destination_station=inp.destination_station,
        scheduled_departure=inp.scheduled_departure,
        scheduled_arrival=inp.scheduled_arrival,
        estimated_delay_minutes=inp.estimated_delay_minutes,
        boarding_cutoff_minutes=inp.boarding_cutoff_minutes,
        platform=inp.platform,
        platform_verified=inp.platform_verified,
        source=inp.source,
    )


def create_app(db_path: str | Path | None = None) -> FastAPI:
    """Create and wire the FastAPI application with local or AWS-configured runtime."""
    app = FastAPI(
        title="Dhundh - Fog Mode API",
        version="1.0.0",
        description="Don't track the train. Protect the connection.",
    )

    cors_raw = os.getenv(
        "DHUNDH_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    )
    allow_origins = [o.strip() for o in cors_raw.split(",") if o.strip()] or ["*"]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    runtime: DhundhRuntime = wire_runtime_handlers(create_runtime(db_path=db_path))
    app.state.runtime = runtime

    @app.exception_handler(KeyError)
    async def key_error_handler(request: Request, exc: KeyError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(IndexError)
    async def index_error_handler(request: Request, exc: IndexError) -> JSONResponse:
        return JSONResponse(status_code=400, content={"detail": str(exc)})

    @app.exception_handler(ValueError)
    async def value_error_handler(request: Request, exc: ValueError) -> JSONResponse:
        return JSONResponse(status_code=400, content={"detail": str(exc)})

    @app.get("/health")
    def health() -> dict[str, Any]:
        alarms = runtime.evaluate_alarms()
        return {
            "status": "ok",
            "service": "dhundh-fog-mode",
            "runtime_mode": runtime.mode_name,
            "aws_live": runtime.mode_name == "aws_boto3",
            "telemetry": alarms,
        }

    # -------------------------------------------------------- Journey Management
    @app.post("/api/journeys", status_code=201)
    def create_journey(req: CreateJourneyRequest) -> dict[str, Any]:
        if req.leg1.scheduled_arrival <= req.leg1.scheduled_departure:
            raise HTTPException(
                status_code=400,
                detail="Leg 1 scheduled arrival must be after Leg 1 scheduled departure.",
            )
        if req.leg2.scheduled_departure <= req.leg1.scheduled_arrival:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled departure must be after Leg 1 scheduled arrival.",
            )
        if req.leg2.scheduled_arrival <= req.leg2.scheduled_departure:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled arrival must be after Leg 2 scheduled departure.",
            )

        jid = req.journey_id or f"j-{uuid.uuid4().hex[:8]}"
        journey = Journey(
            journey_id=jid,
            title=req.title,
            leg1=TrainLeg(**req.leg1.model_dump()),
            leg2=TrainLeg(**req.leg2.model_dump()),
            junction_station=req.junction_station,
            station_layout=req.station_layout,
            boarding_cutoff_minutes=req.boarding_cutoff_minutes,
            traveller=_to_traveller(req.traveller),
            armed=False,
            status="DRAFT",
            corridor_id=req.corridor_id,
            created_at=datetime.now(timezone.utc),
        )
        runtime.save_journey(journey)
        if req.candidates:
            runtime.put_candidates(jid, [_to_candidate(c) for c in req.candidates])
        logger.info("journey.created journey_id=%s", jid)
        return {"journey": journey_to_dict(journey)}

    @app.get("/api/journeys")
    def list_journeys() -> dict[str, Any]:
        journeys = runtime.list_journeys()
        items = []
        for j in journeys:
            items.append(
                {
                    "journey": journey_to_dict(j),
                    "latest_assessment": runtime.get_latest_assessment(j.journey_id),
                    "schedule": runtime.get_schedule(j.journey_id),
                }
            )
        return {"journeys": items, "runtime_mode": runtime.mode_name}

    @app.get("/api/journeys/{journey_id}")
    def get_journey(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        latest = runtime.get_latest_assessment(journey_id)
        return {
            "journey": journey_to_dict(journey),
            "latest_assessment": latest,
            "decision_explanation": (
                build_decision_explanation_from_dict(journey, latest) if latest else None
            ),
            "assessment_history": runtime.list_assessment_history(journey_id),
            "schedule": runtime.get_schedule(journey_id),
            "notifications": runtime.list_notifications(journey_id),
            "candidates": [
                {
                    "train_number": c.train_number,
                    "train_name": c.train_name,
                    "scheduled_departure": c.scheduled_departure.isoformat(),
                    "scheduled_arrival": c.scheduled_arrival.isoformat(),
                    "platform": c.platform if c.platform_verified else None,
                    "platform_verified": c.platform_verified,
                    "source": c.source.value,
                }
                for c in runtime.get_candidates(journey_id)
            ],
            "cached_at": datetime.now(timezone.utc).isoformat(),
            "runtime_mode": runtime.mode_name,
        }

    @app.patch("/api/journeys/{journey_id}")
    def update_journey(journey_id: str, req: UpdateJourneyRequest) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        new_leg1 = TrainLeg(**req.leg1.model_dump()) if req.leg1 else journey.leg1
        new_leg2 = TrainLeg(**req.leg2.model_dump()) if req.leg2 else journey.leg2
        if new_leg1.scheduled_arrival <= new_leg1.scheduled_departure:
            raise HTTPException(
                status_code=400,
                detail="Leg 1 scheduled arrival must be after Leg 1 scheduled departure.",
            )
        if new_leg2.scheduled_departure <= new_leg1.scheduled_arrival:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled departure must be after Leg 1 scheduled arrival.",
            )
        if new_leg2.scheduled_arrival <= new_leg2.scheduled_departure:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled arrival must be after Leg 2 scheduled departure.",
            )
        updated = replace(
            journey,
            title=req.title if req.title is not None else journey.title,
            junction_station=req.junction_station if req.junction_station is not None else journey.junction_station,
            station_layout=req.station_layout if req.station_layout is not None else journey.station_layout,
            boarding_cutoff_minutes=(
                req.boarding_cutoff_minutes
                if req.boarding_cutoff_minutes is not None
                else journey.boarding_cutoff_minutes
            ),
            corridor_id=req.corridor_id if req.corridor_id is not None else journey.corridor_id,
            leg1=new_leg1,
            leg2=new_leg2,
        )
        runtime.save_journey(updated)
        assessment = None
        if updated.armed:
            prev_eval = runtime.get_latest_assessment(journey_id)
            eval_at = (
                prev_eval["evaluated_at"]
                if prev_eval and prev_eval.get("evaluated_at")
                else datetime.now(timezone.utc).isoformat()
            )
            assessment = handle_risk_evaluation(
                runtime, {"journey_id": journey_id, "evaluated_at": eval_at}
            )
        return {"journey": journey_to_dict(updated), "assessment": assessment}

    @app.get("/api/journeys/{journey_id}/assessments")
    def get_journey_assessments(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        return {
            "journey_id": journey_id,
            "assessments": runtime.list_assessment_history(journey_id),
        }

    @app.patch("/api/journeys/{journey_id}/profile")
    def update_profile(journey_id: str, req: TravellerProfileIn) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        updated = replace(journey, traveller=_to_traveller(req))
        runtime.save_journey(updated)
        assessment = None
        if updated.armed:
            prev_eval = runtime.get_latest_assessment(journey_id)
            eval_at = (
                prev_eval["evaluated_at"]
                if prev_eval and prev_eval.get("evaluated_at")
                else datetime.now(timezone.utc).isoformat()
            )
            assessment = handle_risk_evaluation(
                runtime, {"journey_id": journey_id, "evaluated_at": eval_at}
            )
        return {"journey": journey_to_dict(updated), "assessment": assessment}

    @app.post("/api/journeys/{journey_id}/candidates")
    def set_candidates(
        journey_id: str, candidates: list[CandidateTrainIn]
    ) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        runtime.put_candidates(journey_id, [_to_candidate(c) for c in candidates])
        return {"journey_id": journey_id, "candidates_saved": len(candidates)}

    @app.post("/api/journeys/{journey_id}/arm")
    def arm_journey(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        armed_journey = replace(journey, armed=True, status="ARMED")
        runtime.save_journey(armed_journey)
        schedule = runtime.create_schedule(journey_id, interval_seconds=60, max_retries=0)
        assessment = handle_risk_evaluation(
            runtime,
            {
                "journey_id": journey_id,
                "evaluated_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        return {
            "journey": journey_to_dict(armed_journey),
            "schedule": schedule,
            "assessment": assessment,
        }

    @app.post("/api/journeys/{journey_id}/disarm")
    def disarm_journey(
        journey_id: str, req: Optional[DisarmJourneyRequest] = None
    ) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        body = req or DisarmJourneyRequest()
        closed_journey = replace(journey, armed=False, status="COMPLETED")
        runtime.save_journey(closed_journey)
        deleted_schedule = runtime.delete_schedule(journey_id)

        latest = runtime.get_latest_assessment(journey_id)
        notifs = runtime.list_notifications(journey_id)
        history_entry = {
            "history_id": f"hist-{uuid.uuid4().hex[:8]}",
            "journey_id": journey_id,
            "title": journey.title,
            "route": f"{journey.leg1.origin_station} → {journey.junction_station} → {journey.leg2.destination_station}",
            "leg1_train": journey.leg1.train_number,
            "leg2_train": journey.leg2.train_number,
            "final_state": latest["state"] if latest else "UNKNOWN",
            "final_p_miss": latest["p_miss"] if latest else None,
            "notifications_sent": len(notifs),
            "outcome": body.outcome,
            "caught_original_leg2": body.caught_original_leg2,
            "took_backup_train": body.took_backup_train,
            "notes": body.notes,
            "is_simulated": latest["is_simulated"] if latest else False,
            "closed_at": datetime.now(timezone.utc).isoformat(),
        }
        runtime.save_history_entry(history_entry)
        return {
            "journey": journey_to_dict(closed_journey),
            "schedule_deleted": deleted_schedule,
            "history_entry": history_entry,
        }

    # ---------------------------------------------------- Ingest & Platform Change
    @app.post("/api/ingest/observation")
    def ingest_observation(req: IngestObservationRequest) -> dict[str, Any]:
        payload = req.model_dump(mode="json", exclude_none=True)
        return handle_ingest(runtime, payload, trigger_risk_check=True)

    @app.post("/api/journeys/{journey_id}/platform-change")
    def platform_change(
        journey_id: str, req: PlatformChangeRequest
    ) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        latest = runtime.get_latest_assessment(journey_id)
        eval_at = (
            req.evaluated_at.isoformat()
            if req.evaluated_at
            else (
                latest["evaluated_at"]
                if latest and latest.get("evaluated_at")
                else datetime.now(timezone.utc).isoformat()
            )
        )
        return handle_ingest(
            runtime,
            {
                "journey_id": journey_id,
                "evaluated_at": eval_at,
                "platform_update": {
                    "leg": req.leg,
                    "platform": req.platform,
                    "verified": req.verified,
                },
            },
            trigger_risk_check=True,
        )

    # ----------------------------------------------------------- What-If Simulator
    @app.post("/api/journeys/{journey_id}/what-if")
    def what_if(journey_id: str, req: WhatIfRequest) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        latest = runtime.get_latest_assessment(journey_id)
        evaluated_at = req.evaluated_at or (
            datetime.fromisoformat(latest["evaluated_at"])
            if latest and latest.get("evaluated_at")
            else datetime.now(timezone.utc)
        )
        corridor_obs = runtime.get_corridor_observations(
            journey.corridor_id, now_epoch=int(evaluated_at.timestamp())
        )
        candidates = runtime.get_candidates(journey_id)
        sim_assessment = run_what_if_simulation(
            journey=journey,
            evaluated_at=evaluated_at,
            leg1_delay_minutes=req.leg1_delay_minutes,
            leg2_delay_minutes=req.leg2_delay_minutes,
            transfer_adjustment_minutes=req.transfer_adjustment_minutes,
            observation_age_minutes=req.observation_age_minutes,
            corridor_observations=corridor_obs,
            candidates=candidates,
            leg1_platform_override=req.leg1_platform_override,
            leg1_platform_verified_override=req.leg1_platform_verified_override,
            leg2_platform_override=req.leg2_platform_override,
            leg2_platform_verified_override=req.leg2_platform_verified_override,
            fog_severity_override=req.fog_severity_override,
        )
        return {
            "baseline": latest,
            "simulated": assessment_to_dict(sim_assessment),
            "simulated_explanation": build_decision_explanation(journey, sim_assessment),
        }

    # ------------------------------------ Alternatives / Fog / Notifications / History
    @app.get("/api/journeys/{journey_id}/alternatives")
    def get_alternatives(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        latest = runtime.get_latest_assessment(journey_id)
        if latest is None:
            latest = handle_risk_evaluation(runtime, {"journey_id": journey_id})
        return {
            "journey_id": journey_id,
            "state": latest["state"],
            "p_miss": latest["p_miss"],
            "is_simulated": latest["is_simulated"],
            "data_label": latest["data_label"],
            "alternatives": latest["alternatives"],
        }

    @app.get("/api/journeys/{journey_id}/fog-intelligence")
    def get_fog_intelligence(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        latest = runtime.get_latest_assessment(journey_id)
        if latest is None:
            latest = handle_risk_evaluation(runtime, {"journey_id": journey_id})

        eval_dt = datetime.fromisoformat(latest["evaluated_at"])
        now_epoch = int(eval_dt.timestamp())
        corridor_obs = runtime.get_corridor_observations(
            journey.corridor_id, now_epoch=now_epoch
        )
        leg1_obs = runtime.get_latest_observation(
            journey_id, "leg1", now_epoch=now_epoch
        )
        base_delay = leg1_obs.delay_minutes if leg1_obs else 0.0
        leg2_obs = runtime.get_latest_observation(
            journey_id, "leg2", now_epoch=now_epoch
        )
        leg2_delay = leg2_obs.delay_minutes if leg2_obs else 0.0

        # Compute real Monte Carlo age-uncertainty curve using shared engine
        age_curve = []
        for age_min in (2.0, 6.0, 10.0, 14.0, 20.0, 28.0):
            sim = run_what_if_simulation(
                journey=journey,
                evaluated_at=eval_dt,
                leg1_delay_minutes=base_delay,
                leg2_delay_minutes=leg2_delay,
                observation_age_minutes=age_min,
                corridor_observations=corridor_obs,
            )
            age_curve.append(
                {
                    "age_minutes": age_min,
                    "freshness": sim.leg1_freshness.label.value,
                    "uncertainty_spread_minutes": round(
                        sim.leg1_freshness.uncertainty_spread_minutes
                        * sim.fog.uncertainty_multiplier,
                        2,
                    ),
                    "p_miss": sim.p_miss,
                    "state": sim.state.value,
                }
            )

        return {
            "journey_id": journey_id,
            "fog": latest["fog"],
            "leg1_freshness": latest["leg1_freshness"],
            "corridor_trains": [
                {
                    "train_number": c.train_number,
                    "train_name": c.train_name,
                    "delay_minutes": c.delay_minutes,
                    "observed_at": c.observed_at.isoformat(),
                    "distance_ahead_km": c.distance_ahead_km,
                    "source": c.source.value,
                }
                for c in corridor_obs
            ],
            "age_uncertainty_curve": age_curve,
            "why_factors": latest["why_factors"],
        }

    @app.get("/api/journeys/{journey_id}/notifications")
    def get_notifications(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        alert_rec = runtime.get_alert_state(journey_id)
        return {
            "journey_id": journey_id,
            "notifications": runtime.list_notifications(journey_id),
            "event_bus_log": runtime.list_events(journey_id),
            "alert_state": {
                "version": alert_rec.version,
                "last_state": alert_rec.last_state.value if alert_rec.last_state else None,
                "last_alerted_p_miss": alert_rec.last_alerted_p_miss,
                "last_dedup_key": alert_rec.last_dedup_key,
            }
            if alert_rec
            else None,
        }

    @app.get("/api/history")
    def get_history() -> dict[str, Any]:
        return {"history": runtime.list_history()}

    @app.get("/api/history/{journey_id}")
    def get_history_detail(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        history_match = next(
            (h for h in runtime.list_history() if h.get("journey_id") == journey_id),
            None,
        )
        return {
            "journey": journey_to_dict(journey),
            "history_entry": history_match,
            "assessments": runtime.list_assessment_history(journey_id),
            "notifications": runtime.list_notifications(journey_id),
            "events": runtime.list_events(journey_id),
        }

    @app.get("/api/providers")
    def get_providers() -> dict[str, Any]:
        return get_provider_registry_summary()

    # ------------------------------------------------------------------ Replay
    @app.get("/api/replay/scenarios")
    def list_replay_scenarios() -> dict[str, Any]:
        return {"scenarios": list_scenarios_metadata()}

    @app.post("/api/replay/{scenario_id}/start")
    def api_start_replay(
        scenario_id: str, journey_id: Optional[str] = None
    ) -> dict[str, Any]:
        return start_replay_scenario(runtime, scenario_id=scenario_id, journey_id=journey_id)

    @app.post("/api/replay/{journey_id}/step")
    def api_step_replay(journey_id: str, req: ReplayStepRequest) -> dict[str, Any]:
        return run_replay_step(
            runtime,
            scenario_id=req.scenario_id,
            journey_id=journey_id,
            step_index=req.step_index,
        )

    @app.post("/api/replay/{scenario_id}/run-all")
    def api_run_all_replay(
        scenario_id: str, journey_id: Optional[str] = None
    ) -> dict[str, Any]:
        return run_full_replay(runtime, scenario_id=scenario_id, journey_id=journey_id)

    # --------------------------------------------------------------- Telemetry
    @app.get("/api/telemetry/alarms")
    def get_alarms() -> dict[str, Any]:
        return runtime.evaluate_alarms()

    return app


# Module-level ASGI app for `uvicorn backend.api.app:app`
app = create_app()
