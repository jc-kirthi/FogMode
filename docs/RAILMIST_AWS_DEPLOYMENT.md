# RailMist AWS Deployment

## Status

No AWS resources are deployed by this repository session. AWS CloudFormation validation is blocked in the current profile because CloudFormation returns `OptInRequired`.

## Selected production backend

Python/FastAPI/Mangum in `backend/`, deployed from the repository root via SAM. TypeScript/Express remains the local development backend.

## Prerequisites

- AWS account/organization owner must enable required services and resolve `OptInRequired`/subscription restrictions.
- SAM CLI for template build/deploy.
- AWS CLI profile `railmist-dev`, region `ap-south-1`.
- Approved Cognito, DynamoDB, API Gateway, Lambda, EventBridge/SNS, S3, Amplify deployment.

## Local validation

```powershell
python -c "import yaml; ..."
python -m pytest backend/tests -v
```

SAM CLI:

```powershell
sam validate --lint --template-file infra/template.yaml
sam build --template-file infra/template.yaml
sam deploy --guided --config-file infra/samconfig.toml --profile railmist-dev
```

Deployment requires an explicit approved changeset. Cognito outputs must be supplied to Amplify/frontend environment configuration.

## Rollback

- Deploy the previous approved SAM changeset/package from the region stack.
- Restore the prior Amplify deployment and environment variables.
- Do not delete DynamoDB/S3 data during rollback unless explicitly approved.
- Investigate CloudWatch alarms/log groups and EventBridge schedules before retrying.

## Prerequisite validation

Run `scripts/validate-deployment.ps1` locally. It validates SAM/cfn-lint and AWS CLI identity but does not create resources.

## Smoke test

After an approved deployment, run `scripts/smoke-api.ps1 -ApiUrl <approved-api-url> -IdToken <test-token>`; never pass secrets to chat or logs.

## Runtime

Set `DHUNDH_BACKEND_MODE=aws`, DynamoDB table names, `EVENT_BUS_NAME`, and Cognito variables. AWS mode refuses to fall back to local SQLite.

## Frontend

The root Vite build remains `npm run build`, artifact `dist/`. Amplify must receive public API/Cognito values only; never secrets or VITE-prefixed secrets.
