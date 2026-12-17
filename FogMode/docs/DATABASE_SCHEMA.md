# Database Schema — SQLite Local Emulator & Planned DynamoDB

## 1. Local SQLite Runtime (`data/dhundh_local.db`)

Implemented in `backend/adapters/local_runtime.py` (`LocalDhundhRuntime`).

| Table | Primary Key | Key Columns | Purpose |
| --- | --- | --- | --- |
| `trips` | `journey_id` | `payload_json`, `assessment_json`, `updated_at` | Stores `Journey` definitions and latest `RiskAssessment`. |
| `assessment_history` | `id` (auto) | `journey_id`, `evaluated_at`, `payload_json` | Chronological `RiskAssessment` snapshots for Risk Trend & History drill-down. |
| `observations` | `id` (auto) | `journey_id`, `leg`, `observed_at`, `ttl_epoch`, `payload_json` | Leg 1 & Leg 2 observations with TTL expiry (`ttl_epoch <= cutoff` purged). |
| `corridor_observations` | `(corridor_id, train_number)` | `ttl_epoch`, `payload_json` | Latest upstream corridor train delay per corridor with TTL expiry. |
| `candidates` | `journey_id` | `payload_json` | Saved `CandidateTrain` list for alternative ranking. |
| `alert_state` | `journey_id` | `version`, `last_state`, `last_alerted_p_miss`, `last_dedup_key`, `last_alert_at` | Optimistic-locked deduplication state (`BEGIN IMMEDIATE` conditional writes). |
| `notifications` | `notification_id` | `journey_id`, `created_at`, `payload_json` | Local SNS dispatch audit log (`LOCAL_SNS_RUNTIME`). |
| `journey_history` | `history_id` | `journey_id`, `closed_at`, `payload_json` | Disarmed / completed journey summaries. |
| `schedules` | `journey_id` | `schedule_name`, `interval_seconds`, `max_retries`, `status`, `last_heartbeat_at` | Emulated EventBridge Scheduler (`max_retries=0`, deleted on disarm). |
| `event_bus_log` | `event_id` | `journey_id`, `source`, `detail_type`, `created_at`, `detail_json` | Emulated EventBridge `risk.changed` audit trail. |
| `metrics` | `id` (auto) | `name`, `value`, `dimensions_json`, `recorded_at` | Local CloudWatch-style metric store. |

---

## 2. Planned AWS DynamoDB Schema (`infra/template.yaml`)

Implemented in `backend/adapters/aws_boto3.py` (`AwsBoto3Runtime`).

| Table | Key Schema | TTL / Streams | Notes |
| --- | --- | --- | --- |
| `dhundh-trips` | `journey_id` (HASH) | — | Holds journey metadata, `candidate_trains`, `latest_assessment`, and `assessment_history`. |
| `dhundh-observations` | `pk` (HASH), `sk` (RANGE) | `ttl_epoch` TTL + `NEW_IMAGE` Stream | `pk = "{journey_id}#{leg}"` or `"CORRIDOR#{corridor_id}"`. Stream includes `journey_id` and `leg` attributes to trigger `RiskEngineFunction`. |
| `dhundh-alert-state` | `journey_id` (HASH) | — | Uses `ConditionExpression="attribute_not_exists(journey_id)"` or `"version = :exp_v AND last_dedup_key <> :k"`. |
| `dhundh-notifications` | `journey_id` (HASH), `created_at` (RANGE) | — | Stores published SNS notification records per journey. |
| `dhundh-history` | `history_id` (HASH) | — | Stores disarmed journey outcome records. |
