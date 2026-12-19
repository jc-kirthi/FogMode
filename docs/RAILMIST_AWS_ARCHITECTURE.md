# RailMist AWS Architecture

## Production backend decision

The production AWS backend will be the Python/FastAPI/Mangum implementation under `backend/`. The existing TypeScript/Express implementation remains the active local-development backend and an independent contract-preservation implementation. The Python Lambda path is selected because the SAM template and AWS runtime adapter/lambdas already target Python and the repository's deployed AWS design is Python-oriented.

This is not a claim that AWS is deployed or connected. The TypeScript risk engine is not to be ported merely for AWS; the Python implementation remains the AWS production risk engine, while contract and transfer-parity tests protect behavioural compatibility.

## Runtime selection

- `DHUNDH_BACKEND_MODE=local` selects SQLite/local runtime.
- `DHUNDH_BACKEND_MODE=aws` selects `AwsBoto3Runtime`.
- Production AWS runtime selection must not silently fall back to SQLite or memory.

## Data flow

React/Vite -> API Gateway/HTTP API -> FastAPI/Mangum Lambda -> DynamoDB/EventBridge/SNS.

## Services

- API Gateway HTTP API
- Lambda
- DynamoDB
- Cognito (template target)
- EventBridge
- SNS
- S3
- CloudWatch
- KMS/Secrets Manager references where justified
- Amplify Hosting for frontend

Actual AWS deployment remains approval-gated.

## Ownership

In authenticated AWS mode, journey ownership is derived only from verified Cognito `sub` claims. Journey records include `owner_id`; protected journey-scoped requests are checked by middleware and AWS journey listing uses the `owner-updated-index` GSI rather than a table scan.

## Storage

Private S3 historical datasets are uploaded/downloaded through authenticated backend operations. Objects carry owner metadata and downloads use short-lived presigned URLs.

## Scheduled processing

EventBridge Scheduler is used for per-journey monitoring because schedules are journey-specific and can be created/deleted with lifecycle operations. A dedicated `ScheduledMonitorFunction` evaluates journey/disarm state, deletes orphan schedules for missing/disarmed journeys, and records a heartbeat. Notification risk events remain EventBridge/SNS-oriented and notifier deduplication is preserved.
