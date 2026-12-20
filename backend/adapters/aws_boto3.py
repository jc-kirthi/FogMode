"""AWS-ready boto3 adapters for DynamoDB, EventBridge, SNS, and CloudWatch.

Activated only when DHUNDH_BACKEND_MODE=aws (live AWS or LocalStack endpoint).
Requires `boto3` and valid AWS credentials or AWS_ENDPOINT_URL.
"""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Callable, Optional

from backend.core import (
    CandidateTrain,
    CorridorTrainObservation,
    Journey,
    RiskState,
    TrainObservation,
)

from .contracts import AlertStateRecord
from .serialization import (
    candidate_from_dict,
    candidate_to_dict,
    corridor_obs_from_dict,
    corridor_obs_to_dict,
    journey_from_dict,
    journey_to_dict,
    observation_from_dict,
    observation_to_dict,
)


def _to_ddb(value: Any) -> Any:
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: _to_ddb(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [_to_ddb(v) for v in value]
    return value


def _from_ddb(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value) if value % 1 != 0 else int(value)
    if isinstance(value, dict):
        return {k: _from_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_from_ddb(v) for v in value]
    return value


class AwsBoto3Runtime:
    """Production AWS SDK implementation matching the SAM template resources."""

    def __init__(self) -> None:
        try:
            import boto3  # type: ignore[import-not-found]
            from botocore.exceptions import ClientError  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "DHUNDH_BACKEND_MODE=aws requires boto3 to be installed."
            ) from exc

        self._ClientError = ClientError
        endpoint = os.getenv("AWS_ENDPOINT_URL") or None
        region = os.getenv("AWS_REGION", "ap-south-1")

        self._ddb = boto3.resource("dynamodb", region_name=region, endpoint_url=endpoint)
        self._events = boto3.client("events", region_name=region, endpoint_url=endpoint)
        self._scheduler = boto3.client("scheduler", region_name=region, endpoint_url=endpoint)
        self._sns = boto3.client("sns", region_name=region, endpoint_url=endpoint)
        self._cw = boto3.client("cloudwatch", region_name=region, endpoint_url=endpoint)

        self._trips_table = self._ddb.Table(os.getenv("TRIPS_TABLE", "dhundh-trips"))
        self._obs_table = self._ddb.Table(os.getenv("OBSERVATIONS_TABLE", "dhundh-observations"))
        self._alert_table = self._ddb.Table(os.getenv("ALERT_STATE_TABLE", "dhundh-alert-state"))
        self._notif_table = self._ddb.Table(os.getenv("NOTIFICATIONS_TABLE", "dhundh-notifications"))
        self._history_table = self._ddb.Table(os.getenv("HISTORY_TABLE", "dhundh-history"))
        self._assessment_history_table = self._ddb.Table(
            os.getenv("ASSESSMENT_HISTORY_TABLE", "dhundh-assessment-history")
        )

        self._bus_name = os.getenv("EVENT_BUS_NAME", "dhundh-risk-bus")
        self._sns_topic_arn = os.getenv("SNS_TOPIC_ARN", "")
        self._ingest_lambda_arn = os.getenv("INGEST_LAMBDA_ARN", "")
        self._scheduled_monitor_lambda_arn = os.getenv("SCHEDULED_MONITOR_LAMBDA_ARN", "")
        self._provider_poller_lambda_arn = os.getenv("PROVIDER_POLLER_LAMBDA_ARN", "")
        self._scheduler_role_arn = os.getenv("SCHEDULER_ROLE_ARN", "")
        self._event_handlers: dict[str, list[Callable[[dict[str, Any]], Any]]] = {}

    @property
    def mode_name(self) -> str:
        return "aws_boto3"

    def save_journey(self, journey: Journey) -> None:
        item = _to_ddb(journey_to_dict(journey))
        item["updated_at"] = datetime.now(timezone.utc).isoformat()
        if journey.owner_id:
            item["owner_id"] = journey.owner_id
        self._trips_table.put_item(Item=item)

    def reset_journey_runtime_state(self, journey_id: str, corridor_id: str) -> None:
        """Reset transient alert state and leg observations before re-running a replay."""
        self._alert_table.delete_item(Key={"journey_id": journey_id})
        from boto3.dynamodb.conditions import Key  # type: ignore[import-not-found]

        for leg in ("leg1", "leg2"):
            pk = f"{journey_id}#{leg}"
            resp = self._obs_table.query(KeyConditionExpression=Key("pk").eq(pk))
            for it in resp.get("Items", []):
                self._obs_table.delete_item(Key={"pk": pk, "sk": it["sk"]})
        corr_pk = f"CORRIDOR#{corridor_id}"
        corr_resp = self._obs_table.query(KeyConditionExpression=Key("pk").eq(corr_pk))
        for it in corr_resp.get("Items", []):
            self._obs_table.delete_item(Key={"pk": corr_pk, "sk": it["sk"]})

    def get_journey(self, journey_id: str) -> Optional[Journey]:
        resp = self._trips_table.get_item(Key={"journey_id": journey_id})
        item = resp.get("Item")
        return journey_from_dict(_from_ddb(item)) if item else None

    def list_journeys(self, owner_id: str | None = None) -> list[Journey]:
        if owner_id:
            resp = self._trips_table.query(
                IndexName="owner-updated-index",
                KeyConditionExpression="owner_id = :owner_id",
                ExpressionAttributeValues={":owner_id": owner_id},
                ScanIndexForward=False,
            )
            return [journey_from_dict(_from_ddb(item)) for item in resp.get("Items", [])]
        resp = self._trips_table.scan()
        return [journey_from_dict(_from_ddb(item)) for item in resp.get("Items", [])]

    def delete_journey(self, journey_id: str, owner_id: str | None = None) -> bool:
        response = self._trips_table.get_item(Key={"journey_id": journey_id})
        if not response.get("Item"):
            return False
        kwargs: dict[str, Any] = {"Key": {"journey_id": journey_id}}
        if owner_id:
            kwargs.update({
                "ConditionExpression": "owner_id = :owner_id",
                "ExpressionAttributeValues": {":owner_id": owner_id},
            })
        self._trips_table.delete_item(**kwargs)
        return True

    def save_latest_assessment(
        self, journey_id: str, assessment_dict: dict[str, Any]
    ) -> None:
        self._trips_table.update_item(
            Key={"journey_id": journey_id},
            UpdateExpression="SET latest_assessment = :a, updated_at = :u",
            ExpressionAttributeValues={
                ":a": _to_ddb(assessment_dict),
                ":u": datetime.now(timezone.utc).isoformat(),
            },
        )
        evaluated_at = str(assessment_dict.get("evaluated_at") or datetime.now(timezone.utc).isoformat())
        self._assessment_history_table.put_item(
            Item=_to_ddb({
                "journey_id": journey_id,
                "evaluated_at": evaluated_at,
                "assessment": assessment_dict,
                "ttl_epoch": int(datetime.now(timezone.utc).timestamp()) + 31 * 24 * 60 * 60,
            })
        )

    def get_latest_assessment(self, journey_id: str) -> Optional[dict[str, Any]]:
        resp = self._trips_table.get_item(Key={"journey_id": journey_id})
        item = resp.get("Item") or {}
        raw = item.get("latest_assessment")
        return _from_ddb(raw) if raw else None

    def list_assessment_history(self, journey_id: str) -> list[dict[str, Any]]:
        response = self._assessment_history_table.query(
            KeyConditionExpression="journey_id = :journey_id",
            ExpressionAttributeValues={":journey_id": journey_id},
            ScanIndexForward=False,
        )
        items = response.get("Items", [])
        history = [_from_ddb(item).get("assessment") for item in items]
        return [assessment for assessment in history if assessment]

    def put_observation(
        self,
        journey_id: str,
        leg: str,
        observation: TrainObservation,
        ttl_seconds: int = 21600,
    ) -> int:
        ttl_epoch = int(observation.observed_at.timestamp()) + ttl_seconds
        pk = f"{journey_id}#{leg}"
        item = _to_ddb(observation_to_dict(observation))
        item["pk"] = pk
        item["sk"] = observation.observed_at.isoformat()
        item["journey_id"] = journey_id
        item["leg"] = leg
        item["ttl_epoch"] = ttl_epoch
        self._obs_table.put_item(Item=item)
        return ttl_epoch

    def get_latest_observation(
        self, journey_id: str, leg: str, now_epoch: Optional[int] = None
    ) -> Optional[TrainObservation]:
        from boto3.dynamodb.conditions import Key  # type: ignore[import-not-found]

        cutoff = now_epoch or int(datetime.now(timezone.utc).timestamp())
        resp = self._obs_table.query(
            KeyConditionExpression=Key("pk").eq(f"{journey_id}#{leg}"),
            ScanIndexForward=False,
            Limit=1,
        )
        items = resp.get("Items", [])
        if not items or int(items[0].get("ttl_epoch", 0)) <= cutoff:
            return None
        return observation_from_dict(_from_ddb(items[0]))

    def put_corridor_observation(
        self,
        corridor_id: str,
        observation: CorridorTrainObservation,
        ttl_seconds: int = 21600,
    ) -> None:
        ttl_epoch = int(observation.observed_at.timestamp()) + ttl_seconds
        item = _to_ddb(corridor_obs_to_dict(observation))
        item["pk"] = f"CORRIDOR#{corridor_id}"
        item["sk"] = observation.train_number
        item["ttl_epoch"] = ttl_epoch
        self._obs_table.put_item(Item=item)

    def get_corridor_observations(
        self, corridor_id: str, now_epoch: Optional[int] = None
    ) -> list[CorridorTrainObservation]:
        from boto3.dynamodb.conditions import Key  # type: ignore[import-not-found]

        cutoff = now_epoch or int(datetime.now(timezone.utc).timestamp())
        resp = self._obs_table.query(
            KeyConditionExpression=Key("pk").eq(f"CORRIDOR#{corridor_id}")
        )
        return [
            corridor_obs_from_dict(_from_ddb(it))
            for it in resp.get("Items", [])
            if int(it.get("ttl_epoch", 0)) > cutoff
        ]

    def put_candidates(
        self, journey_id: str, candidates: list[CandidateTrain]
    ) -> None:
        self._trips_table.update_item(
            Key={"journey_id": journey_id},
            UpdateExpression="SET candidate_trains = :c",
            ExpressionAttributeValues={
                ":c": [_to_ddb(candidate_to_dict(c)) for c in candidates]
            },
        )

    def get_candidates(self, journey_id: str) -> list[CandidateTrain]:
        resp = self._trips_table.get_item(Key={"journey_id": journey_id})
        item = resp.get("Item") or {}
        return [candidate_from_dict(_from_ddb(c)) for c in item.get("candidate_trains", [])]

    def get_alert_state(self, journey_id: str) -> Optional[AlertStateRecord]:
        resp = self._alert_table.get_item(Key={"journey_id": journey_id})
        item = resp.get("Item")
        if not item:
            return None
        d = _from_ddb(item)
        return AlertStateRecord(
            journey_id=d["journey_id"],
            version=int(d["version"]),
            last_state=RiskState(d["last_state"]) if d.get("last_state") else None,
            last_alerted_p_miss=d.get("last_alerted_p_miss"),
            last_dedup_key=d.get("last_dedup_key"),
            last_alert_at=(
                datetime.fromisoformat(d["last_alert_at"])
                if d.get("last_alert_at")
                else None
            ),
        )

    def conditional_put_alert_state(
        self,
        *,
        journey_id: str,
        expected_version: int,
        new_state: RiskState,
        p_miss: float,
        dedup_key: str,
        alert_at: datetime,
    ) -> bool:
        try:
            if expected_version == 0:
                self._alert_table.put_item(
                    Item={
                        "journey_id": journey_id,
                        "version": 1,
                        "last_state": new_state.value,
                        "last_alerted_p_miss": Decimal(str(p_miss)),
                        "last_dedup_key": dedup_key,
                        "last_alert_at": alert_at.isoformat(),
                    },
                    ConditionExpression="attribute_not_exists(journey_id)",
                )
            else:
                self._alert_table.update_item(
                    Key={"journey_id": journey_id},
                    UpdateExpression=(
                        "SET version = :next_v, last_state = :s, "
                        "last_alerted_p_miss = :p, last_dedup_key = :k, last_alert_at = :t"
                    ),
                    ConditionExpression="version = :exp_v AND last_dedup_key <> :k",
                    ExpressionAttributeValues={
                        ":next_v": expected_version + 1,
                        ":exp_v": expected_version,
                        ":s": new_state.value,
                        ":p": Decimal(str(p_miss)),
                        ":k": dedup_key,
                        ":t": alert_at.isoformat(),
                    },
                )
            return True
        except self._ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def record_notification(self, entry: dict[str, Any]) -> None:
        item = _to_ddb(entry)
        item.setdefault("notification_id", str(uuid.uuid4()))
        item.setdefault("created_at", datetime.now(timezone.utc).isoformat())
        self._notif_table.put_item(Item=item)

    def list_notifications(self, journey_id: str) -> list[dict[str, Any]]:
        from boto3.dynamodb.conditions import Key  # type: ignore[import-not-found]

        resp = self._notif_table.query(
            KeyConditionExpression=Key("journey_id").eq(journey_id),
            ScanIndexForward=False,
        )
        return [_from_ddb(it) for it in resp.get("Items", [])]

    def save_history_entry(self, entry: dict[str, Any]) -> None:
        item = _to_ddb(entry)
        item.setdefault("history_id", str(uuid.uuid4()))
        item.setdefault("closed_at", datetime.now(timezone.utc).isoformat())
        self._history_table.put_item(Item=item)

    def list_history(self) -> list[dict[str, Any]]:
        resp = self._history_table.scan()
        return [_from_ddb(it) for it in resp.get("Items", [])]

    def create_schedule(
        self, journey_id: str, interval_seconds: int = 60, max_retries: int = 0
    ) -> dict[str, Any]:
        name = f"dhundh-monitor-{journey_id}"
        rate_min = max(1, interval_seconds // 60)
        poller_arn = self._provider_poller_lambda_arn or self._scheduled_monitor_lambda_arn or self._ingest_lambda_arn
        target = {
            "Arn": poller_arn,
            "RoleArn": self._scheduler_role_arn,
            "Input": json.dumps({"journey_id": journey_id, "source": "eventbridge_schedule"}),
            "RetryPolicy": {"MaximumRetryAttempts": max_retries},
        }
        params = {
            "Name": name,
            "ScheduleExpression": f"rate({rate_min} minute{'s' if rate_min > 1 else ''})",
            "FlexibleTimeWindow": {"Mode": "OFF"},
            "Target": target,
        }
        try:
            self._scheduler.get_schedule(Name=name)
            self._scheduler.update_schedule(**params)
        except self._ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code not in {"ResourceNotFoundException"}:
                raise
            self._scheduler.create_schedule(**params)
        return {
            "journey_id": journey_id,
            "schedule_name": name,
            "interval_seconds": interval_seconds,
            "max_retries": max_retries,
            "status": "ENABLED",
        }

    def delete_schedule(self, journey_id: str) -> bool:
        try:
            self._scheduler.delete_schedule(Name=f"dhundh-monitor-{journey_id}")
            return True
        except self._ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"ResourceNotFoundException"}:
                return True
            raise

    def get_schedule(self, journey_id: str) -> Optional[dict[str, Any]]:
        try:
            resp = self._scheduler.get_schedule(Name=f"dhundh-monitor-{journey_id}")
            return {"journey_id": journey_id, "schedule_name": resp["Name"], "status": resp["State"]}
        except self._ClientError:
            return None

    def list_schedules(self) -> list[dict[str, Any]]:
        resp = self._scheduler.list_schedules(NamePrefix="dhundh-monitor-")
        return [{"schedule_name": s["Name"], "status": s["State"]} for s in resp.get("Schedules", [])]

    def touch_schedule_heartbeat(self, journey_id: str, timestamp: datetime) -> None:
        self.record_metric("ScheduleHeartbeat", 1.0, {"JourneyId": journey_id})

    def register_event_handler(
        self, detail_type: str, handler: Callable[[dict[str, Any]], Any]
    ) -> None:
        self._event_handlers.setdefault(detail_type, []).append(handler)

    def publish_event(
        self, source: str, detail_type: str, detail: dict[str, Any]
    ) -> dict[str, Any]:
        self._events.put_events(
            Entries=[
                {
                    "Source": source,
                    "DetailType": detail_type,
                    "Detail": json.dumps(detail),
                    "EventBusName": self._bus_name,
                }
            ]
        )
        return {"source": source, "detail_type": detail_type, "detail": detail}

    def list_events(self, journey_id: Optional[str] = None) -> list[dict[str, Any]]:
        return []

    def publish_sns_alert(
        self,
        *,
        journey_id: str,
        subject: str,
        message: str,
        channels: list[str],
        metadata: dict[str, Any],
    ) -> dict[str, Any]:
        resp = self._sns.publish(
            TopicArn=self._sns_topic_arn,
            Subject=subject[:100],
            Message=message,
        )
        entry = {
            "notification_id": resp["MessageId"],
            "journey_id": journey_id,
            "subject": subject,
            "message": message,
            "channels": channels,
            "delivery_mode": "AWS_SNS",
            "status": "PUBLISHED_SNS",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "metadata": metadata,
        }
        self.record_notification(entry)
        return entry

    def record_metric(self, name: str, value: float, dimensions: dict[str, str]) -> None:
        self._cw.put_metric_data(
            Namespace="Dhundh/FogMode",
            MetricData=[
                {
                    "MetricName": name,
                    "Dimensions": [{"Name": k, "Value": v} for k, v in dimensions.items()],
                    "Value": float(value),
                }
            ],
        )

    def evaluate_alarms(self, now: Optional[datetime] = None) -> dict[str, Any]:
        resp = self._cw.describe_alarms(AlarmNamePrefix="Dhundh-")
        alarms = [
            {
                "alarm": a["AlarmName"],
                "state": a["StateValue"],
                "detail": a.get("StateReason", ""),
            }
            for a in resp.get("MetricAlarms", [])
        ]
        return {
            "runtime_mode": self.mode_name,
            "evaluated_at": (now or datetime.now(timezone.utc)).isoformat(),
            "alarms": alarms,
            "status": "ALARM" if any(a["state"] == "ALARM" for a in alarms) else "OK",
        }
