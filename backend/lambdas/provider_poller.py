"""Poll an authorized railway provider and forward normalized observations to ingest."""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from typing import Any

import boto3

from backend.adapters.factory import create_runtime
from backend.providers.railradar import RailRadarProvider

logger = logging.getLogger("dhundh.lambda.provider_poller")


def _railradar_api_key(secret_arn: str) -> str:
    raw: str
    if secret_arn:
        secret = boto3.client("secretsmanager").get_secret_value(SecretId=secret_arn)
        raw = secret.get("SecretString", "")
        if not raw:
            raise RuntimeError("Railway provider secret is empty")
    else:
        raw = os.getenv("RAILRADAR_API_KEY", "").strip()
        if not raw:
            env_path = os.getenv("RAILRADAR_ENV_FILE", ".env.local")
            try:
                with open(env_path, encoding="utf-8") as env_file:
                    for line in env_file:
                        key, separator, value = line.strip().partition("=")
                        if separator and key == "RAILRADAR_API_KEY":
                            raw = value.strip().strip("\"'")
                            break
            except OSError:
                pass
        if not raw:
            raise RuntimeError("RailRadar API key is unavailable")
    try:
        values = json.loads(raw)
    except json.JSONDecodeError:
        values = raw
    if isinstance(values, dict):
        api_key = values.get("api_key") or values.get("authorization")
        if isinstance(api_key, str) and api_key.lower().startswith("bearer "):
            api_key = api_key[7:].strip()
    else:
        api_key = values
    if not isinstance(api_key, str) or not api_key.strip():
        raise RuntimeError("Railway provider secret has no api_key")
    return api_key.strip()


def _record_request_usage() -> dict[str, Any]:
    table_name = os.getenv("RAILRADAR_USAGE_TABLE", "")
    if not table_name:
        return {"status": "untracked"}
    budget = int(os.getenv("RAILRADAR_MONTHLY_BUDGET", "400"))
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    table = boto3.resource("dynamodb").Table(table_name)
    try:
        table.update_item(
            Key={"usage_month": month},
            UpdateExpression="ADD #n :one",
            ConditionExpression="if_not_exists(#n, :zero) < :budget",
            ExpressionAttributeNames={"#n": "request_count"},
            ExpressionAttributeValues={":one": 1, ":zero": 0, ":budget": budget},
        )
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return {"status": "budget_exhausted", "usage_month": month, "budget": budget}
    item = table.get_item(Key={"usage_month": month}).get("Item", {})
    return {
        "status": "recorded",
        "usage_month": month,
        "budget": budget,
        "request_count": int(item.get("request_count", 0)),
    }


def _cached_observation(train_number: str) -> dict[str, Any] | None:
    table_name = os.getenv("RAILRADAR_CACHE_TABLE", "")
    if not table_name:
        return None
    item = boto3.resource("dynamodb").Table(table_name).get_item(
        Key={"train_number": train_number}
    ).get("Item")
    if not item:
        return None
    if int(item.get("ttl_epoch", 0)) <= int(datetime.now(timezone.utc).timestamp()):
        return None
    observation = item.get("observation")
    return observation if isinstance(observation, dict) else None


def _cache_observation(train_number: str, observation: dict[str, Any]) -> None:
    table_name = os.getenv("RAILRADAR_CACHE_TABLE", "")
    if not table_name:
        return
    ttl_seconds = int(os.getenv("RAILRADAR_CACHE_TTL_SECONDS", "900"))
    boto3.resource("dynamodb").Table(table_name).put_item(
        Item={
            "train_number": train_number,
            "observation": observation,
            "ttl_epoch": int(datetime.now(timezone.utc).timestamp()) + ttl_seconds,
        }
    )


def _acquire_observation_lock(train_number: str) -> bool:
    table_name = os.getenv("RAILRADAR_CACHE_TABLE", "")
    if not table_name:
        return True
    table = boto3.resource("dynamodb").Table(table_name)
    lock_key = f"LOCK#{train_number}"
    try:
        table.put_item(
            Item={
                "train_number": lock_key,
                "ttl_epoch": int(datetime.now(timezone.utc).timestamp()) + 120,
            },
            ConditionExpression="attribute_not_exists(train_number)",
        )
        return True
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return False


def _release_observation_lock(train_number: str) -> None:
    table_name = os.getenv("RAILRADAR_CACHE_TABLE", "")
    if not table_name:
        return
    boto3.resource("dynamodb").Table(table_name).delete_item(
        Key={"train_number": f"LOCK#{train_number}"}
    )


def _invoke(lambda_arn: str, payload: dict[str, Any]) -> dict[str, Any]:
    response = boto3.client("lambda").invoke(
        FunctionName=lambda_arn,
        InvocationType="RequestResponse",
        Payload=json.dumps(payload).encode("utf-8"),
    )
    raw = response.get("Payload")
    body = raw.read().decode("utf-8") if raw else "{}"
    parsed = json.loads(body)
    if response.get("FunctionError"):
        raise RuntimeError(f"Target Lambda failed: {parsed}")
    return parsed if isinstance(parsed, dict) else {}


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    journey_id = event.get("journey_id") or event.get("detail", {}).get("journey_id")
    if not journey_id:
        return {"status": "failed", "reason": "journey_id_required"}

    enabled = os.getenv("RAILWAY_PROVIDER_ENABLED", "false").lower() in {"1", "true", "yes"}
    scheduled_monitor_arn = os.getenv("SCHEDULED_MONITOR_LAMBDA_ARN", "")
    ingest_arn = os.getenv("INGEST_LAMBDA_ARN", "")

    if not enabled:
        if scheduled_monitor_arn:
            return _invoke(scheduled_monitor_arn, {"journey_id": str(journey_id), "source": "provider_poller_disabled"})
        return {"status": "completed", "reason": "provider_disabled"}

    base_url = os.getenv("RAILRADAR_BASE_URL", "https://api.railradar.in").strip()
    secret_arn = os.getenv("RAILWAY_PROVIDER_SECRET_ARN", "").strip()
    if not ingest_arn:
        raise RuntimeError("Ingest Lambda ARN is required")

    runtime = create_runtime()
    journey = runtime.get_journey(str(journey_id))
    if journey is None:
        return {"status": "completed", "reason": "journey_not_found"}
    if not journey.armed:
        return {"status": "completed", "reason": "journey_not_armed"}

    provider = RailRadarProvider(
        api_key=_railradar_api_key(secret_arn),
        base_url=base_url,
        timeout_seconds=float(os.getenv("RAILWAY_PROVIDER_TIMEOUT_SECONDS", "10")),
    )
    payload: dict[str, Any] = {
        "journey_id": str(journey_id),
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
    }
    usage: dict[str, Any] = {"status": "cache_only"}
    observations: dict[str, dict[str, Any]] = {}
    for train_number in dict.fromkeys(
        [journey.leg1.train_number, journey.leg2.train_number]
    ):
        train_number = str(train_number).strip()
        if not train_number:
            continue
        observed = _cached_observation(train_number)
        if observed is None:
            if not _acquire_observation_lock(train_number):
                continue
            usage = _record_request_usage()
            if usage.get("status") == "budget_exhausted":
                return {
                    "status": "completed",
                    "reason": "provider_budget_exhausted",
                    "usage": usage,
                }
            try:
                observed = provider.fetch_live(train_number)
                _cache_observation(train_number, observed)
            finally:
                _release_observation_lock(train_number)
        observations[train_number] = observed

    leg1 = observations.get(journey.leg1.train_number)
    leg2 = observations.get(journey.leg2.train_number)
    for payload_key, observed in (("leg1_observation", leg1), ("leg2_observation", leg2)):
        if not observed or observed.get("delay_minutes") is None:
            continue
        payload[payload_key] = {
            "train_number": observed["train_number"],
            "observed_at": observed["provider_timestamp"],
            "delay_minutes": observed["delay_minutes"],
            "source": "LIVE_FEED",
            "source_name": "RailRadar",
            "platform": observed.get("platform"),
            "platform_verified": observed.get("platform") is not None,
        }

    result = _invoke(ingest_arn, payload)
    logger.info("provider_poller.completed journey_id=%s", journey_id)
    return {"status": "completed", "journey_id": str(journey_id), "ingest": result, "usage": usage}
