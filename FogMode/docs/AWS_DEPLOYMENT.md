# AWS Deployment Guide (SAM + Amplify)

> **Important:** The application has **not** been deployed to AWS in this workspace. Do not run `sam deploy` or provision cloud resources without explicit authorization and valid AWS credentials.

## 1. Planned AWS Architecture (`infra/template.yaml`)

- **DynamoDB Tables (On-Demand):**
  - `dhundh-trips` (`journey_id` HASH)
  - `dhundh-observations` (`pk` HASH, `sk` RANGE, TTL `ttl_epoch`, `NEW_IMAGE` Stream)
  - `dhundh-alert-state` (`journey_id` HASH, optimistic conditional writes)
  - `dhundh-notifications` (`journey_id` HASH, `created_at` RANGE)
  - `dhundh-history` (`history_id` HASH)
- **EventBridge & SNS:**
  - `DhundhRiskBus` (`dhundh-risk-bus`) routing `risk.changed` events from `RiskEngineFunction` to `NotifierFunction`
  - `DhundhAlertsTopic` (`dhundh-alerts`) SNS topic
  - `SchedulerExecutionRole` assumed by `scheduler.amazonaws.com` to invoke `IngestFunction` (`max_retries=0`)
- **Lambda Functions (`python3.13`, `CodeUri: ../`):**
  - `IngestFunction` (`backend.lambdas.ingest.lambda_handler`)
  - `RiskEngineFunction` (`backend.lambdas.risk_engine.lambda_handler`, DynamoDB Stream trigger)
  - `NotifierFunction` (`backend.lambdas.notifier.lambda_handler`, EventBridge rule trigger)
  - `ApiFunction` (`backend.lambdas.api_handler.lambda_handler` using `Mangum`, behind `DhundhHttpApi`)
- **CloudWatch Alarms:** `SilentFeedAlarm`, `StuckScheduleAlarm`, `RiskEngineErrorAlarm`.

## 2. Lambda Dependencies

Root `requirements.txt` (used by `sam build` for `CodeUri: ../`) and `backend/requirements-aws.txt` include:
- `fastapi==0.115.0`
- `pydantic==2.9.2`
- `mangum==0.19.0`
- `boto3==1.35.90`

## 3. Deployment Steps (After Approval)

1. Ensure AWS CLI & AWS SAM CLI are installed and configured (`aws sts get-caller-identity`).
2. Build and deploy backend stack:
   ```bash
   sam build -t infra/template.yaml
   sam deploy --config-file infra/samconfig.toml --parameter-overrides CorsAllowOrigins=https://<your-amplify-domain>
   ```
3. Note `ApiUrl` from SAM stack outputs.
4. Host `frontend/` via AWS Amplify using `amplify.yml` and set `VITE_API_BASE_URL=<ApiUrl>` in Amplify environment variables.
5. Subscribe email/SMS endpoints to `DhundhAlertsTopic` (`AlertsTopicArn` output) if real SNS delivery is desired.
6. Never commit AWS credentials or live railway API keys; pass `DHUNDH_LIVE_RAIL_API_KEY` via AWS Secrets Manager / SSM Parameter Store if connecting an authorized rail provider.
