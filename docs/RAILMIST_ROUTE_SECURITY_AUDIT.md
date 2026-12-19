# RailMist API Route Security Audit

## Public

- `GET /health` — public health/telemetry. Avoids secrets and in AWS production should remain minimal.
- `GET /api/providers` — public provider registry/status.
- `GET /api/replay/scenarios` — public replay metadata.

## Authenticated / owner-scoped

All `/api/journeys/*`, `/api/history*`, `/api/datasets*`, replay execution with a journey, and journey notifications are authenticated in AWS mode and owner-scoped when authentication is enabled. Cognito `sub` is the only accepted identity.

## Route inventory

| Method | Path | Auth | Ownership | Notes |
|---|---|---|---|---|
| GET | `/health` | Public | N/A | Runtime/telemetry |
| POST | `/api/journeys` | AWS: Cognito | Owner assigned from `sub` | Create |
| GET | `/api/journeys` | AWS: Cognito | GSI owner filter | List |
| GET | `/api/journeys/{journey_id}` | AWS: Cognito | Middleware + runtime check | Detail |
| PATCH | `/api/journeys/{journey_id}` | AWS: Cognito | Middleware + runtime check | Update |
| GET | `/api/journeys/{journey_id}/assessments` | AWS: Cognito | Journey owner | History |
| PATCH | `/api/journeys/{journey_id}/profile` | AWS: Cognito | Journey owner | Profile |
| POST | `/api/journeys/{journey_id}/candidates` | AWS: Cognito | Journey owner | Candidates |
| POST | `/api/journeys/{journey_id}/arm` | AWS: Cognito | Journey owner | Creates schedule |
| POST | `/api/journeys/{journey_id}/disarm` | AWS: Cognito | Journey owner | Deletes schedule/archive |
| POST | `/api/ingest/observation` | AWS: Cognito + ingestion key | Journey owner | Internal/provider ingestion is additionally key-gated |
| POST | `/api/journeys/{journey_id}/platform-change` | AWS: Cognito + ingestion key | Journey owner | Protected ingestion |
| POST | `/api/journeys/{journey_id}/what-if` | AWS: Cognito | Journey owner | Non-mutating |
| GET | `/api/journeys/{journey_id}/alternatives` | AWS: Cognito | Journey owner | |
| GET | `/api/journeys/{journey_id}/fog-intelligence` | AWS: Cognito | Journey owner | |
| GET | `/api/journeys/{journey_id}/notifications` | AWS: Cognito | Journey owner | |
| GET | `/api/history` | AWS: Cognito | Owner-filtered by owned journey IDs | |
| GET | `/api/history/{journey_id}` | AWS: Cognito | Journey owner | |
| DELETE | `/api/journeys/{journey_id}` | AWS: Cognito | Conditional owner delete | |
| GET | `/api/providers` | Public | N/A | |
| POST | `/api/datasets` | AWS: Cognito | Owner metadata | AWS runtime only |
| GET | `/api/datasets/download` | AWS: Cognito | Owner metadata | AWS runtime only |
| GET | `/api/replay/scenarios` | Public | N/A | |
| POST | `/api/replay/{scenario_id}/start` | AWS: Cognito for owned replay | Owner assigned/check | |
| POST | `/api/replay/{journey_id}/step` | AWS: Cognito | Journey owner | |
| POST | `/api/replay/{scenario_id}/run-all` | AWS: Cognito for owned replay | Journey owner when supplied | |
| GET | `/api/telemetry/alarms` | AWS: Cognito; should be admin/internal in production | N/A | Intended operational endpoint |

## Remaining controls

- API Gateway authorizer plus application JWT verification are defense-in-depth.
- `/api/telemetry/alarms` should be restricted to an administrative/ops role or moved internal.
- Replay routes are not ordinary live-ingestion routes and should remain clearly simulated.
- Public replay metadata is safe; replay execution is not a live-data source.
