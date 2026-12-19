"""Local SQLite-backed DynamoDB, EventBridge, SNS, and CloudWatch runtime.

Implements real TTL expiry, atomic conditional writes (for deduplicated alerts),
EventBridge scheduler tracking (retries=0), in-process EventBridge bus dispatch,
and local SNS notification logging without requiring AWS credentials.
"""

from __future__ import annotations

import json
import logging
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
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

logger = logging.getLogger("dhundh.local_runtime")


class LocalDhundhRuntime:
    """Thread-safe local emulation of DynamoDB, EventBridge, SNS, and CloudWatch."""

    def __init__(self, db_path: str | Path = "data/dhundh_local.db") -> None:
        self._db_path = str(db_path)
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._event_handlers: dict[str, list[Callable[[dict[str, Any]], Any]]] = {}
        self._init_schema()

    @property
    def mode_name(self) -> str:
        return "local_sqlite_emulator"

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS trips (
                    journey_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL,
                    assessment_json TEXT,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS observations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    journey_id TEXT NOT NULL,
                    leg TEXT NOT NULL,
                    observed_at TEXT NOT NULL,
                    ttl_epoch INTEGER NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_obs_lookup
                    ON observations(journey_id, leg, observed_at DESC);
                CREATE TABLE IF NOT EXISTS corridor_observations (
                    corridor_id TEXT NOT NULL,
                    train_number TEXT NOT NULL,
                    ttl_epoch INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    PRIMARY KEY (corridor_id, train_number)
                );
                CREATE TABLE IF NOT EXISTS candidates (
                    journey_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS alert_state (
                    journey_id TEXT PRIMARY KEY,
                    version INTEGER NOT NULL,
                    last_state TEXT,
                    last_alerted_p_miss REAL,
                    last_dedup_key TEXT,
                    last_alert_at TEXT
                );
                CREATE TABLE IF NOT EXISTS notifications (
                    notification_id TEXT PRIMARY KEY,
                    journey_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS journey_history (
                    history_id TEXT PRIMARY KEY,
                    journey_id TEXT NOT NULL,
                    closed_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS assessment_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    journey_id TEXT NOT NULL,
                    evaluated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_assessment_history_lookup
                    ON assessment_history(journey_id, evaluated_at DESC);
                CREATE TABLE IF NOT EXISTS schedules (
                    journey_id TEXT PRIMARY KEY,
                    schedule_name TEXT NOT NULL,
                    interval_seconds INTEGER NOT NULL,
                    max_retries INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    last_heartbeat_at TEXT
                );
                CREATE TABLE IF NOT EXISTS event_bus_log (
                    event_id TEXT PRIMARY KEY,
                    journey_id TEXT,
                    source TEXT NOT NULL,
                    detail_type TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    detail_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS metrics (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    value REAL NOT NULL,
                    dimensions_json TEXT NOT NULL,
                    recorded_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    @staticmethod
    def _now_epoch(now: Optional[datetime] = None) -> int:
        ref = now or datetime.now(timezone.utc)
        return int(ref.timestamp())

    # ------------------------------------------------------------------ Trips
    def save_journey(self, journey: Journey) -> None:
        with self._lock:
            now_iso = datetime.now(timezone.utc).isoformat()
            self._conn.execute(
                """
                INSERT INTO trips (journey_id, payload_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(journey_id) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (journey.journey_id, json.dumps(journey_to_dict(journey)), now_iso),
            )
            self._conn.commit()

    def reset_journey_runtime_state(self, journey_id: str, corridor_id: str) -> None:
        """Clear transient observations, alert state, notifications, and corridor replay state."""
        with self._lock:
            self._conn.execute("DELETE FROM observations WHERE journey_id = ?", (journey_id,))
            self._conn.execute("DELETE FROM corridor_observations WHERE corridor_id = ?", (corridor_id,))
            self._conn.execute("DELETE FROM alert_state WHERE journey_id = ?", (journey_id,))
            self._conn.execute("DELETE FROM notifications WHERE journey_id = ?", (journey_id,))
            self._conn.execute("DELETE FROM event_bus_log WHERE journey_id = ?", (journey_id,))
            self._conn.commit()

    def get_journey(self, journey_id: str) -> Optional[Journey]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM trips WHERE journey_id = ?", (journey_id,)
            ).fetchone()
            if not row:
                return None
            return journey_from_dict(json.loads(row["payload_json"]))

    def list_journeys(self, owner_id: str | None = None) -> list[Journey]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM trips ORDER BY updated_at DESC"
            ).fetchall()
            journeys = [journey_from_dict(json.loads(r["payload_json"])) for r in rows]
            return journeys if owner_id is None else [j for j in journeys if j.owner_id == owner_id]

    def delete_journey(self, journey_id: str, owner_id: str | None = None) -> bool:
        with self._lock:
            if owner_id is not None:
                row = self._conn.execute(
                    "SELECT payload_json FROM trips WHERE journey_id = ?", (journey_id,)
                ).fetchone()
                if not row or journey_from_dict(json.loads(row["payload_json"])).owner_id != owner_id:
                    return False
            cursor = self._conn.execute(
                "DELETE FROM trips WHERE journey_id = ?", (journey_id,)
            )
            self._conn.execute(
                "DELETE FROM observations WHERE journey_id = ?", (journey_id,)
            )
            self._conn.execute(
                "DELETE FROM assessment_history WHERE journey_id = ?", (journey_id,)
            )
            self._conn.execute(
                "DELETE FROM notifications WHERE journey_id = ?", (journey_id,)
            )
            self._conn.execute(
                "DELETE FROM event_bus_log WHERE journey_id = ?", (journey_id,)
            )
            self._conn.execute(
                "DELETE FROM schedules WHERE journey_id = ?", (journey_id,)
            )
            self._conn.commit()
            return cursor.rowcount > 0

    def save_latest_assessment(
        self, journey_id: str, assessment_dict: dict[str, Any]
    ) -> None:
        with self._lock:
            now_iso = datetime.now(timezone.utc).isoformat()
            self._conn.execute(
                """
                UPDATE trips
                SET assessment_json = ?, updated_at = ?
                WHERE journey_id = ?
                """,
                (json.dumps(assessment_dict), now_iso, journey_id),
            )
            self._conn.execute(
                """
                INSERT INTO assessment_history (journey_id, evaluated_at, payload_json)
                VALUES (?, ?, ?)
                """,
                (
                    journey_id,
                    str(assessment_dict.get("evaluated_at") or now_iso),
                    json.dumps(assessment_dict),
                ),
            )
            self._conn.commit()

    def get_latest_assessment(self, journey_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT assessment_json FROM trips WHERE journey_id = ?", (journey_id,)
            ).fetchone()
            if not row or not row["assessment_json"]:
                return None
            return json.loads(row["assessment_json"])

    def list_assessment_history(self, journey_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT payload_json FROM assessment_history
                WHERE journey_id = ?
                ORDER BY evaluated_at DESC
                """,
                (journey_id,),
            ).fetchall()
            return [json.loads(row["payload_json"]) for row in rows]

    # ----------------------------------------------------------- Observations (TTL)
    def put_observation(
        self,
        journey_id: str,
        leg: str,
        observation: TrainObservation,
        ttl_seconds: int = 21600,
    ) -> int:
        ttl_epoch = int(observation.observed_at.timestamp()) + ttl_seconds
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO observations (journey_id, leg, observed_at, ttl_epoch, payload_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    journey_id,
                    leg,
                    observation.observed_at.isoformat(),
                    ttl_epoch,
                    json.dumps(observation_to_dict(observation)),
                ),
            )
            self._conn.commit()
        return ttl_epoch

    def get_latest_observation(
        self, journey_id: str, leg: str, now_epoch: Optional[int] = None
    ) -> Optional[TrainObservation]:
        cutoff = now_epoch if now_epoch is not None else self._now_epoch()
        with self._lock:
            self._conn.execute(
                "DELETE FROM observations WHERE ttl_epoch <= ?", (cutoff,)
            )
            self._conn.commit()
            row = self._conn.execute(
                """
                SELECT payload_json FROM observations
                WHERE journey_id = ? AND leg = ? AND ttl_epoch > ?
                ORDER BY observed_at DESC, id DESC
                LIMIT 1
                """,
                (journey_id, leg, cutoff),
            ).fetchone()
            if not row:
                return None
            return observation_from_dict(json.loads(row["payload_json"]))

    def put_corridor_observation(
        self,
        corridor_id: str,
        observation: CorridorTrainObservation,
        ttl_seconds: int = 21600,
    ) -> None:
        ttl_epoch = int(observation.observed_at.timestamp()) + ttl_seconds
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO corridor_observations (corridor_id, train_number, ttl_epoch, payload_json)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(corridor_id, train_number) DO UPDATE SET
                    ttl_epoch = excluded.ttl_epoch,
                    payload_json = excluded.payload_json
                """,
                (
                    corridor_id,
                    observation.train_number,
                    ttl_epoch,
                    json.dumps(corridor_obs_to_dict(observation)),
                ),
            )
            self._conn.commit()

    def get_corridor_observations(
        self, corridor_id: str, now_epoch: Optional[int] = None
    ) -> list[CorridorTrainObservation]:
        cutoff = now_epoch if now_epoch is not None else self._now_epoch()
        with self._lock:
            self._conn.execute(
                "DELETE FROM corridor_observations WHERE ttl_epoch <= ?", (cutoff,)
            )
            self._conn.commit()
            rows = self._conn.execute(
                """
                SELECT payload_json FROM corridor_observations
                WHERE corridor_id = ? AND ttl_epoch > ?
                """,
                (corridor_id, cutoff),
            ).fetchall()
            return [corridor_obs_from_dict(json.loads(r["payload_json"])) for r in rows]

    # -------------------------------------------------------------- Candidates
    def put_candidates(
        self, journey_id: str, candidates: list[CandidateTrain]
    ) -> None:
        with self._lock:
            payload = json.dumps([candidate_to_dict(c) for c in candidates])
            self._conn.execute(
                """
                INSERT INTO candidates (journey_id, payload_json)
                VALUES (?, ?)
                ON CONFLICT(journey_id) DO UPDATE SET payload_json = excluded.payload_json
                """,
                (journey_id, payload),
            )
            self._conn.commit()

    def get_candidates(self, journey_id: str) -> list[CandidateTrain]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM candidates WHERE journey_id = ?",
                (journey_id,),
            ).fetchone()
            if not row:
                return []
            return [candidate_from_dict(item) for item in json.loads(row["payload_json"])]

    # ---------------------------------------------- AlertState (Conditional Write)
    def get_alert_state(self, journey_id: str) -> Optional[AlertStateRecord]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM alert_state WHERE journey_id = ?", (journey_id,)
            ).fetchone()
            if not row:
                return None
            return AlertStateRecord(
                journey_id=row["journey_id"],
                version=int(row["version"]),
                last_state=RiskState(row["last_state"]) if row["last_state"] else None,
                last_alerted_p_miss=row["last_alerted_p_miss"],
                last_dedup_key=row["last_dedup_key"],
                last_alert_at=(
                    datetime.fromisoformat(row["last_alert_at"])
                    if row["last_alert_at"]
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
        """Atomic conditional write matching DynamoDB ConditionExpression semantics.

        Succeeds ONLY if:
        - No row exists yet and expected_version == 0, OR
        - Existing row has version == expected_version AND last_dedup_key != dedup_key.
        """
        with self._lock:
            cur = self._conn.cursor()
            cur.execute("BEGIN IMMEDIATE")
            try:
                row = cur.execute(
                    "SELECT version, last_dedup_key FROM alert_state WHERE journey_id = ?",
                    (journey_id,),
                ).fetchone()
                if row is None:
                    if expected_version != 0:
                        self._conn.rollback()
                        return False
                    cur.execute(
                        """
                        INSERT INTO alert_state
                            (journey_id, version, last_state, last_alerted_p_miss, last_dedup_key, last_alert_at)
                        VALUES (?, 1, ?, ?, ?, ?)
                        """,
                        (journey_id, new_state.value, p_miss, dedup_key, alert_at.isoformat()),
                    )
                    self._conn.commit()
                    return True

                current_version = int(row["version"])
                if current_version != expected_version or row["last_dedup_key"] == dedup_key:
                    self._conn.rollback()
                    return False

                cur.execute(
                    """
                    UPDATE alert_state
                    SET version = ?, last_state = ?, last_alerted_p_miss = ?,
                        last_dedup_key = ?, last_alert_at = ?
                    WHERE journey_id = ? AND version = ?
                    """,
                    (
                        current_version + 1,
                        new_state.value,
                        p_miss,
                        dedup_key,
                        alert_at.isoformat(),
                        journey_id,
                        expected_version,
                    ),
                )
                if cur.rowcount != 1:
                    self._conn.rollback()
                    return False
                self._conn.commit()
                return True
            except Exception:
                self._conn.rollback()
                raise

    # ---------------------------------------------------------- Notifications
    def record_notification(self, entry: dict[str, Any]) -> None:
        with self._lock:
            nid = entry.get("notification_id") or str(uuid.uuid4())
            created = entry.get("created_at") or datetime.now(timezone.utc).isoformat()
            self._conn.execute(
                """
                INSERT INTO notifications (notification_id, journey_id, created_at, payload_json)
                VALUES (?, ?, ?, ?)
                """,
                (nid, entry["journey_id"], created, json.dumps(entry)),
            )
            self._conn.commit()

    def list_notifications(self, journey_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT payload_json FROM notifications
                WHERE journey_id = ?
                ORDER BY created_at DESC
                """,
                (journey_id,),
            ).fetchall()
            return [json.loads(r["payload_json"]) for r in rows]

    # ------------------------------------------------------------ History
    def save_history_entry(self, entry: dict[str, Any]) -> None:
        with self._lock:
            hid = entry.get("history_id") or str(uuid.uuid4())
            closed = entry.get("closed_at") or datetime.now(timezone.utc).isoformat()
            self._conn.execute(
                """
                INSERT INTO journey_history (history_id, journey_id, closed_at, payload_json)
                VALUES (?, ?, ?, ?)
                """,
                (hid, entry["journey_id"], closed, json.dumps(entry)),
            )
            self._conn.commit()

    def list_history(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM journey_history ORDER BY closed_at DESC"
            ).fetchall()
            return [json.loads(r["payload_json"]) for r in rows]

    # -------------------------------------------------- EventBridge Scheduler
    def create_schedule(
        self, journey_id: str, interval_seconds: int = 60, max_retries: int = 0
    ) -> dict[str, Any]:
        now_iso = datetime.now(timezone.utc).isoformat()
        schedule_name = f"dhundh-monitor-{journey_id}"
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO schedules
                    (journey_id, schedule_name, interval_seconds, max_retries, status, created_at, last_heartbeat_at)
                VALUES (?, ?, ?, ?, 'ENABLED', ?, ?)
                ON CONFLICT(journey_id) DO UPDATE SET
                    interval_seconds = excluded.interval_seconds,
                    max_retries = excluded.max_retries,
                    status = 'ENABLED',
                    last_heartbeat_at = excluded.last_heartbeat_at
                """,
                (journey_id, schedule_name, interval_seconds, max_retries, now_iso, now_iso),
            )
            self._conn.commit()
        return self.get_schedule(journey_id)  # type: ignore[return-value]

    def delete_schedule(self, journey_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM schedules WHERE journey_id = ?", (journey_id,)
            )
            self._conn.commit()
            return cur.rowcount > 0

    def get_schedule(self, journey_id: str) -> Optional[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM schedules WHERE journey_id = ?", (journey_id,)
            ).fetchone()
            return dict(row) if row else None

    def list_schedules(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM schedules ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def touch_schedule_heartbeat(self, journey_id: str, timestamp: datetime) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE schedules SET last_heartbeat_at = ? WHERE journey_id = ?",
                (timestamp.isoformat(), journey_id),
            )
            self._conn.commit()

    # -------------------------------------------------------- EventBridge Bus
    def register_event_handler(
        self, detail_type: str, handler: Callable[[dict[str, Any]], Any]
    ) -> None:
        self._event_handlers.setdefault(detail_type, []).append(handler)

    def publish_event(
        self, source: str, detail_type: str, detail: dict[str, Any]
    ) -> dict[str, Any]:
        event_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        event_envelope = {
            "event_id": event_id,
            "source": source,
            "detail_type": detail_type,
            "created_at": created_at,
            "detail": detail,
        }
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO event_bus_log (event_id, journey_id, source, detail_type, created_at, detail_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id,
                    detail.get("journey_id"),
                    source,
                    detail_type,
                    created_at,
                    json.dumps(detail),
                ),
            )
            self._conn.commit()

        logger.info("eventbridge.put_events detail_type=%s journey_id=%s", detail_type, detail.get("journey_id"))
        for handler in self._event_handlers.get(detail_type, []):
            handler(event_envelope)
        return event_envelope

    def list_events(self, journey_id: Optional[str] = None) -> list[dict[str, Any]]:
        with self._lock:
            if journey_id:
                rows = self._conn.execute(
                    "SELECT * FROM event_bus_log WHERE journey_id = ? ORDER BY created_at DESC",
                    (journey_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM event_bus_log ORDER BY created_at DESC"
                ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["detail"] = json.loads(d.pop("detail_json"))
                out.append(d)
            return out

    # -------------------------------------------------------------------- SNS
    def publish_sns_alert(
        self,
        *,
        journey_id: str,
        subject: str,
        message: str,
        channels: list[str],
        metadata: dict[str, Any],
    ) -> dict[str, Any]:
        message_id = f"local-sns-{uuid.uuid4()}"
        created_at = datetime.now(timezone.utc).isoformat()
        entry = {
            "notification_id": message_id,
            "journey_id": journey_id,
            "subject": subject,
            "message": message,
            "channels": channels,
            "delivery_mode": "LOCAL_SNS_RUNTIME",
            "status": "DELIVERED_LOCAL",
            "created_at": created_at,
            "metadata": metadata,
        }
        self.record_notification(entry)
        logger.info("sns.publish_local journey_id=%s channels=%s subject=%s", journey_id, channels, subject)
        return entry

    # ----------------------------------------------------- CloudWatch Telemetry
    def record_metric(self, name: str, value: float, dimensions: dict[str, str]) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO metrics (name, value, dimensions_json, recorded_at)
                VALUES (?, ?, ?, ?)
                """,
                (name, float(value), json.dumps(dimensions), now_iso),
            )
            self._conn.commit()

    def evaluate_alarms(self, now: Optional[datetime] = None) -> dict[str, Any]:
        ref = now or datetime.now(timezone.utc)
        alarms: list[dict[str, Any]] = []
        schedules = self.list_schedules()
        for sched in schedules:
            hb_raw = sched.get("last_heartbeat_at")
            if hb_raw:
                hb = datetime.fromisoformat(hb_raw)
                if hb.tzinfo is None:
                    hb = hb.replace(tzinfo=timezone.utc)
                lag_sec = (ref - hb).total_seconds()
                if lag_sec > sched["interval_seconds"] * 3:
                    alarms.append(
                        {
                            "alarm": "StuckScheduleAlarm",
                            "state": "ALARM",
                            "journey_id": sched["journey_id"],
                            "detail": f"Schedule heartbeat delayed by {int(lag_sec)}s",
                        }
                    )
        # Check silent feeds across armed journeys
        for journey in self.list_journeys():
            if not journey.armed:
                continue
            latest_obs = self.get_latest_observation(
                journey.journey_id, "leg1", now_epoch=int(ref.timestamp())
            )
            if latest_obs is None:
                alarms.append(
                    {
                        "alarm": "SilentFeedAlarm",
                        "state": "ALARM",
                        "journey_id": journey.journey_id,
                        "detail": "Armed journey has no active Leg 1 observation",
                    }
                )
        return {
            "runtime_mode": self.mode_name,
            "evaluated_at": ref.isoformat(),
            "active_schedules": len(schedules),
            "alarms_in_alert": len(alarms),
            "alarms": alarms,
            "status": "ALARM" if alarms else "OK",
        }
