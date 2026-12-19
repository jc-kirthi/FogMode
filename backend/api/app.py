"""FastAPI backend for Dhundh - Fog Mode."""

from __future__ import annotations

import logging
import hmac
import os
import re
import base64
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
    run_what_if_simulation,
)
from backend.lambdas.ingest import handle_ingest
from backend.lambdas.pipeline import wire_runtime_handlers
from backend.lambdas.risk_engine import handle_risk_evaluation
from backend.replay.engine import run_full_replay, run_replay_step, start_replay_scenario
from backend.replay.scenarios import list_scenarios_metadata

from .schemas import (
    CandidateTrainIn,
    CreateJourneyRequest,
    DisarmJourneyRequest,
    HistoricalDatasetUploadRequest,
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


def _verify_cognito_token(request: Request) -> dict[str, Any]:
    mode = os.getenv("DHUNDH_BACKEND_MODE", "local").strip().lower()
    if mode != "aws" or os.getenv("RAILMIST_AUTH_ENABLED", "false").lower() not in {"1", "true", "yes"}:
        return {}

    pool_id = os.getenv("DHUNDH_COGNITO_USER_POOL_ID")
    client_id = os.getenv("DHUNDH_COGNITO_CLIENT_ID")
    region = os.getenv("AWS_REGION", "ap-south-1")
    if not pool_id or not client_id:
        raise HTTPException(status_code=503, detail="Authentication configuration is incomplete.")

    authorization = request.headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    try:
        import jwt
        import requests

        jwks_url = f"https://cognito-idp.{region}.amazonaws.com/{pool_id}/.well-known/jwks.json"
        jwks = requests.get(jwks_url, timeout=3).json()
        header = jwt.get_unverified_header(token)
        key = next((item for item in jwks.get("keys", []) if item.get("kid") == header.get("kid")), None)
        if key is None:
            raise HTTPException(status_code=401, detail="Authentication token is invalid.")
        claims = jwt.decode(
            token,
            jwt.algorithms.RSAAlgorithm.from_jwk(key),
            algorithms=["RS256"],
            issuer=f"https://cognito-idp.{region}.amazonaws.com/{pool_id}",
        )
        if claims.get("token_use") != "id" or claims.get("aud") != client_id:
            raise HTTPException(status_code=401, detail="Authentication token is invalid.")
        return claims
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("authentication.verification_failed error=%s", type(exc).__name__)
        raise HTTPException(status_code=401, detail="Authentication token is invalid.") from exc


def _authorize_ingestion(request: Request) -> None:
    if os.getenv("DHUNDH_BACKEND_MODE") != "aws" and os.getenv("RAILMIST_ENV") != "production":
        return

    configured_key = os.getenv("RAILMIST_INGEST_API_KEY")
    if not configured_key:
        raise HTTPException(status_code=503, detail="Ingestion API key is not configured.")
    supplied_key = request.headers.get("x-railmist-ingest-key", "")
    if not hmac.compare_digest(supplied_key, configured_key):
        raise HTTPException(status_code=401, detail="Unauthorized ingestion request.")


def _auth_enabled() -> bool:
    return os.getenv("RAILMIST_AUTH_ENABLED", "false").lower() in {"1", "true", "yes"}


def _authenticated_subject(request: Request) -> str:
    if not _auth_enabled():
        return "local-development"
    claims = getattr(request.state, "claims", None) or {}
    subject = claims.get("sub")
    if not subject:
        raise HTTPException(status_code=401, detail="Authenticated subject is missing.")
    return str(subject)


def role_groups(groups: Any) -> list[str]:
    if isinstance(groups, list):
        return [str(group) for group in groups]
    if isinstance(groups, str):
        return [group for group in groups.split(",") if group]
    return []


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


def _build_decision_explanation(journey: Journey, assessment: dict[str, Any] | None) -> dict[str, Any] | None:
    if assessment is None:
        return None
    pct = round(float(assessment["p_miss"]) * 100)
    return {
        "narrative": (
            f"Leg 1 ({journey.leg1.train_number}) has an estimated "
            f"{assessment['leg1_expected_delay_minutes']:.1f} minute delay and Leg 2 "
            f"({journey.leg2.train_number}) has an estimated "
            f"{assessment['leg2_expected_delay_minutes']:.1f} minute delay."
        ),
        "expected_leg1_arrival": (
            journey.leg1.scheduled_arrival.isoformat()
        ),
        "expected_leg2_departure": (
            journey.leg2.scheduled_departure.isoformat()
        ),
        "information_received": assessment["why_factors"][0] if assessment.get("why_factors") else "",
        "data_freshness": assessment["data_label"],
        "estimated_delay": (
            f"Leg 1 +{assessment['leg1_expected_delay_minutes']:.1f} min, "
            f"Leg 2 +{assessment['leg2_expected_delay_minutes']:.1f} min"
        ),
        "transfer_needed": (
            f"Transfer at {journey.junction_station} is estimated at "
            f"{assessment['transfer']['min_minutes']:.1f}-{assessment['transfer']['max_minutes']:.1f} min."
        ),
        "connection_margin": f"Median remaining margin is {assessment['margin_p50_minutes']:.1f} min.",
        "fog_influence": f"Corridor fog uncertainty multiplier is {assessment['fog']['uncertainty_multiplier']}x.",
        "alert_reason": assessment["alert_decision"]["reason"],
        "next_action": f"Current state is {assessment['state']} ({pct}% miss risk).",
    }


def create_app(db_path: str | Path | None = None) -> FastAPI:
    """Create and wire the FastAPI application with local or AWS-configured runtime."""
    app = FastAPI(
        title="Dhundh - Fog Mode API",
        version="1.0.0",
        description="Don't track the train. Protect the connection.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    runtime: DhundhRuntime = wire_runtime_handlers(create_runtime(db_path=db_path))
    app.state.runtime = runtime

    @app.middleware("http")
    async def authenticate_requests(request: Request, call_next):
        request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
        request.state.request_id = request_id
        if _auth_enabled():
            try:
                claims = _verify_cognito_token(request)
            except HTTPException as exc:
                return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
            request.state.claims = claims

            # Ownership enforcement for journey-scoped protected resources.
            match = re.match(r"^/api/(?:journeys|history)/([^/?]+)", request.url.path)
            if match:
                journey_id = match.group(1)
                journey = runtime.get_journey(journey_id)
                if journey is not None and journey.owner_id != str(claims.get("sub")):
                    return JSONResponse(status_code=403, content={"detail": "Forbidden"})
        try:
            response = await call_next(request)
        except Exception:
            logger.exception(
                "request.failed request_id=%s method=%s path=%s",
                request_id,
                request.method,
                request.url.path,
            )
            raise
        response.headers["x-request-id"] = request_id
        return response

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
    def create_journey(request: Request, req: CreateJourneyRequest) -> dict[str, Any]:
        if req.leg2.scheduled_departure <= req.leg1.scheduled_arrival:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled departure must be after Leg 1 scheduled arrival.",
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
            owner_id=_authenticated_subject(request),
        )
        runtime.save_journey(journey)
        if req.candidates:
            runtime.put_candidates(jid, [_to_candidate(c) for c in req.candidates])
        logger.info("journey.created journey_id=%s", jid)
        return {"journey": journey_to_dict(journey)}

    @app.get("/api/journeys")
    def list_journeys(request: Request) -> dict[str, Any]:
        subject = _authenticated_subject(request)
        journeys = runtime.list_journeys(subject if _auth_enabled() else None)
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
            "decision_explanation": _build_decision_explanation(journey, latest),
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

        leg1 = TrainLeg(**req.leg1.model_dump()) if req.leg1 is not None else journey.leg1
        leg2 = TrainLeg(**req.leg2.model_dump()) if req.leg2 is not None else journey.leg2
        if leg2.scheduled_departure <= leg1.scheduled_arrival:
            raise HTTPException(
                status_code=400,
                detail="Leg 2 scheduled departure must be after Leg 1 scheduled arrival.",
            )

        updated = replace(
            journey,
            title=req.title if req.title is not None else journey.title,
            leg1=leg1,
            leg2=leg2,
            junction_station=req.junction_station if req.junction_station is not None else journey.junction_station,
            station_layout=req.station_layout if req.station_layout is not None else journey.station_layout,
            boarding_cutoff_minutes=(
                req.boarding_cutoff_minutes
                if req.boarding_cutoff_minutes is not None
                else journey.boarding_cutoff_minutes
            ),
            corridor_id=req.corridor_id if req.corridor_id is not None else journey.corridor_id,
        )
        runtime.save_journey(updated)
        assessment = None
        if updated.armed:
            assessment = handle_risk_evaluation(
                runtime,
                {
                    "journey_id": journey_id,
                    "evaluated_at": (
                        runtime.get_latest_assessment(journey_id) or {}
                    ).get("evaluated_at", datetime.now(timezone.utc).isoformat()),
                },
            )
        return {"journey": journey_to_dict(updated), "assessment": assessment}

    @app.get("/api/journeys/{journey_id}/assessments")
    def get_assessment_history(journey_id: str) -> dict[str, Any]:
        if runtime.get_journey(journey_id) is None:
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
    def ingest_observation(request: Request, req: IngestObservationRequest) -> dict[str, Any]:
        _authorize_ingestion(request)
        if _auth_enabled():
            journey = runtime.get_journey(req.journey_id)
            if journey is None:
                raise HTTPException(status_code=404, detail=f"Journey '{req.journey_id}' not found")
            if journey.owner_id != _authenticated_subject(request):
                raise HTTPException(status_code=403, detail="Forbidden")
        payload = req.model_dump(mode="json", exclude_none=True)
        return handle_ingest(runtime, payload, trigger_risk_check=True)

    @app.post("/api/journeys/{journey_id}/platform-change")
    def platform_change(
        journey_id: str, request: Request, req: PlatformChangeRequest
    ) -> dict[str, Any]:
        _authorize_ingestion(request)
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
    def get_history(request: Request) -> dict[str, Any]:
        history = runtime.list_history()
        if _auth_enabled():
            subject = _authenticated_subject(request)
            owned_ids = {j.journey_id for j in runtime.list_journeys(subject)}
            history = [entry for entry in history if entry.get("journey_id") in owned_ids]
        return {"history": history}

    @app.get("/api/history/{journey_id}")
    def get_history_detail(journey_id: str) -> dict[str, Any]:
        journey = runtime.get_journey(journey_id)
        if journey is None:
            raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
        history_entry = next(
            (entry for entry in runtime.list_history() if entry.get("journey_id") == journey_id),
            None,
        )
        return {
            "journey": journey_to_dict(journey),
            "history_entry": history_entry,
            "assessments": runtime.list_assessment_history(journey_id),
            "notifications": runtime.list_notifications(journey_id),
            "events": runtime.list_events(journey_id),
        }

    @app.delete("/api/journeys/{journey_id}", status_code=204)
    def delete_journey(journey_id: str, request: Request) -> None:
        runtime.delete_journey(journey_id, _authenticated_subject(request) if _auth_enabled() else None)

    @app.get("/api/providers")
    def get_providers() -> dict[str, Any]:
        live_url = (os.getenv("DHUNDH_LIVE_RAIL_API_URL") or "").strip()
        live_key = (os.getenv("DHUNDH_LIVE_RAIL_API_KEY") or "").strip()
        live_configured = bool(live_url and live_key)
        checked_at = datetime.now(timezone.utc).isoformat()
        return {
            "live_feed_connected": False,
            "active_mode": "SIMULATION_AND_MANUAL",
            "provider_health": {
                "simulation_replay": {
                    "available": True,
                    "status": "healthy",
                    "checked_at": checked_at,
                },
                "manual_ingest": {
                    "available": True,
                    "status": "healthy",
                    "checked_at": checked_at,
                },
                "indian_railways_live": {
                    "available": False,
                    "status": "degraded" if live_configured else "unavailable",
                    "checked_at": checked_at,
                    "detail": (
                        "Configured, but no authorized live adapter is connected."
                        if live_configured
                        else "No live provider configuration."
                    ),
                },
            },
            "labelling_policy": {
                "LIVE": "Direct authorized feed <= 6 min old",
                "ESTIMATED": "Feed 6-12 min old or corridor heuristic prior",
                "STALE": "Feed >= 12 min old or missing observation",
                "SIMULATION": "Scripted replay or What-If scenario (never presented as live)",
            },
            "providers": [
                {
                    "provider_id": "simulation_replay",
                    "display_name": "Fog-Night Replay Simulator",
                    "source_kind": "SIMULATION_REPLAY",
                    "is_live": False,
                    "configured": True,
                    "requires_api_key": False,
                    "status_detail": "Active — local replay scenarios.",
                },
                {
                    "provider_id": "manual_ingest",
                    "display_name": "Manual Observation & Platform Feed",
                    "source_kind": "USER_INPUT",
                    "is_live": False,
                    "configured": True,
                    "requires_api_key": False,
                    "status_detail": "Active via ingestion endpoints.",
                },
                {
                    "provider_id": "indian_railways_live",
                    "display_name": "Live Railway Running-Status Adapter",
                    "source_kind": "LIVE_FEED",
                    "is_live": False,
                    "configured": live_configured,
                    "requires_api_key": True,
                    "status_detail": (
                        "Configuration present, but no authorized live adapter is connected."
                        if live_configured
                        else "Not connected — no live railway provider configured."
                    ),
                },
            ],
        }

    @app.post("/api/datasets")
    def upload_historical_dataset(request: Request, req: HistoricalDatasetUploadRequest) -> dict[str, Any]:
        if os.getenv("DHUNDH_BACKEND_MODE", "local").strip().lower() != "aws":
            raise HTTPException(status_code=409, detail="S3 datasets are available only in AWS runtime.")
        try:
            content = base64.b64decode(req.content_base64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="content_base64 is not valid base64.") from exc
        from backend.storage.s3 import RailMistS3Storage
        storage = RailMistS3Storage()
        key = storage.put_historical_dataset(
            key=req.key,
            data=content,
            owner_id=_authenticated_subject(request),
            metadata=req.metadata,
        )
        return {"key": key}

    @app.get("/api/datasets/download")
    def download_historical_dataset(request: Request, key: str) -> dict[str, Any]:
        if os.getenv("DHUNDH_BACKEND_MODE", "local").strip().lower() != "aws":
            raise HTTPException(status_code=409, detail="S3 datasets are available only in AWS runtime.")
        from backend.storage.s3 import RailMistS3Storage
        storage = RailMistS3Storage()
        try:
            url = storage.signed_download_url(key, _authenticated_subject(request))
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail="Forbidden") from exc
        return {"download_url": url}

    # ------------------------------------------------------------------ Replay
    @app.get("/api/replay/scenarios")
    def list_replay_scenarios() -> dict[str, Any]:
        return {"scenarios": list_scenarios_metadata()}

    @app.post("/api/replay/{scenario_id}/start")
    def api_start_replay(
        scenario_id: str, request: Request, journey_id: Optional[str] = None
    ) -> dict[str, Any]:
        if _auth_enabled() and journey_id:
            existing = runtime.get_journey(journey_id)
            if existing is not None and existing.owner_id != _authenticated_subject(request):
                raise HTTPException(status_code=403, detail="Forbidden")
        result = start_replay_scenario(runtime, scenario_id=scenario_id, journey_id=journey_id)
        if _auth_enabled():
            replay_journey = runtime.get_journey(str(result["journey_id"]))
            if replay_journey is not None:
                runtime.save_journey(
                    replace(replay_journey, owner_id=_authenticated_subject(request))
                )
        return result

    @app.post("/api/replay/{journey_id}/step")
    def api_step_replay(journey_id: str, request: Request, req: ReplayStepRequest) -> dict[str, Any]:
        if _auth_enabled():
            journey = runtime.get_journey(journey_id)
            if journey is None:
                raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
            if journey.owner_id != _authenticated_subject(request):
                raise HTTPException(status_code=403, detail="Forbidden")
        return run_replay_step(
            runtime,
            scenario_id=req.scenario_id,
            journey_id=journey_id,
            step_index=req.step_index,
        )

    @app.post("/api/replay/{scenario_id}/run-all")
    def api_run_all_replay(
        scenario_id: str, request: Request, journey_id: Optional[str] = None
    ) -> dict[str, Any]:
        if _auth_enabled() and journey_id:
            journey = runtime.get_journey(journey_id)
            if journey is None:
                raise HTTPException(status_code=404, detail=f"Journey '{journey_id}' not found")
            if journey.owner_id != _authenticated_subject(request):
                raise HTTPException(status_code=403, detail="Forbidden")
        return run_full_replay(runtime, scenario_id=scenario_id, journey_id=journey_id)

    # --------------------------------------------------------------- Telemetry
    @app.get("/api/telemetry/alarms")
    def get_alarms(request: Request) -> dict[str, Any]:
        if _auth_enabled():
            claims = getattr(request.state, "claims", {}) or {}
            groups = claims.get("cognito:groups", [])
            if "railmist-admin" not in role_groups(groups):
                raise HTTPException(status_code=403, detail="Forbidden")
        return runtime.evaluate_alarms()

    return app


# Module-level ASGI app for `uvicorn backend.api.app:app`
app = create_app()
