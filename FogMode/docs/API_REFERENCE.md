# Backend API Reference

Base URL (local): `http://127.0.0.1:8000` (interactive OpenAPI docs at `/docs`).

## Health & Providers

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Returns `status`, `runtime_mode` (`local_sqlite_emulator` or `aws_boto3`), `aws_live` boolean, and alarm telemetry. |
| `GET` | `/api/providers` | Returns railway data provider registry status (`live_feed_connected`, active mode, labelling policy). |
| `GET` | `/api/telemetry/alarms` | Evaluates `StuckScheduleAlarm` and `SilentFeedAlarm` across active schedules/armed journeys. |

## Journeys & Profiles

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/journeys` | Create a two-leg journey (`201 Created`). Validates `leg1.arrival > leg1.departure`, `leg2.departure > leg1.arrival`, `leg2.arrival > leg2.departure`. |
| `GET` | `/api/journeys` | List all saved journeys with `latest_assessment` and `schedule`. |
| `GET` | `/api/journeys/{journey_id}` | Get full journey detail, `latest_assessment`, `decision_explanation`, `assessment_history`, `schedule`, `notifications`, and `candidates`. |
| `PATCH` | `/api/journeys/{journey_id}` | Edit title, junction, layout, cutoff, corridor, or Leg 1/2 details. Recalculates risk if armed. |
| `PATCH` | `/api/journeys/{journey_id}/profile` | Update `TravellerProfileIn` (`elderly`, `wheelchair`, `luggage_count`, `heavy_luggage`, `walking_speed`, `alert_tone`, `language`, thresholds, channels). Recalculates risk if armed. |
| `POST` | `/api/journeys/{journey_id}/candidates` | Replace candidate backup trains for the journey. |
| `POST` | `/api/journeys/{journey_id}/arm` | Arm monitoring (`ARMED`), create schedule (`max_retries=0`), and run initial risk evaluation. |
| `POST` | `/api/journeys/{journey_id}/disarm` | Close journey (`COMPLETED`), delete schedule, and archive summary to `journey_history`. |
| `GET` | `/api/journeys/{journey_id}/assessments` | Return chronological `RiskAssessment` history for charts and auditing. |

## Observations, Platform Changes & Intelligence

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/ingest/observation` | Ingest Leg 1, Leg 2, and/or corridor observations, touch schedule heartbeat, and evaluate risk pipeline. |
| `POST` | `/api/journeys/{journey_id}/platform-change` | Update Leg 1 or Leg 2 platform (`verified` flag), force alert re-evaluation if changed, and return updated assessment. |
| `POST` | `/api/journeys/{journey_id}/what-if` | Non-mutating Monte Carlo simulation supporting delay, transfer adjustment, observation age, platform overrides, and `fog_severity_override`. Returns `baseline`, `simulated`, and `simulated_explanation`. |
| `GET` | `/api/journeys/{journey_id}/alternatives` | Return ranked alternatives with verified-platform gating (`platform` is `null` if `platform_verified=false`). |
| `GET` | `/api/journeys/{journey_id}/fog-intelligence` | Return corridor fog analysis, upstream corridor trains, and 6-point Monte Carlo age-uncertainty curve (`2m..28m`). |
| `GET` | `/api/journeys/{journey_id}/notifications` | Return dispatched notifications, `event_bus_log`, and optimistic-locked `alert_state`. |

## History & Replay

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/history` | List archived completed/disarmed journey history entries. |
| `GET` | `/api/history/{journey_id}` | Inspect full history detail (`journey`, `history_entry`, `assessments`, `notifications`, `events`). |
| `GET` | `/api/replay/scenarios` | List available replay scenarios (`ananya_winter_fog`, `platform_shift_wheelchair`). |
| `POST` | `/api/replay/{scenario_id}/start` | Reset runtime state for the scenario journey, save/arm it, and execute Step 0. |
| `POST` | `/api/replay/{journey_id}/step` | Execute a single chronological replay step (`step_index`). |
| `POST` | `/api/replay/{scenario_id}/run-all` | Execute all replay steps and return full timeline, notifications, and naive-rule benchmark comparison. |

## Error Handling

- `400 Bad Request`: Invalid schedule ordering, out-of-range `step_index`, or domain `ValueError`.
- `404 Not Found`: Unknown `journey_id` or `scenario_id`.
- `422 Unprocessable Entity`: Pydantic schema validation error (e.g., invalid `walking_speed`, `language`, or negative delay).
