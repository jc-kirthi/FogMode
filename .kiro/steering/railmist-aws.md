# RailMist — AWS Context & Steering

<!-- BEGIN AWS Agent Toolkit rules -->
## AWS Guidance for the new AWS experience

This user has signed up for the new AWS experience. This experience lets you sign into AWS using a social provider and requires the following additional context.

Where this guidance conflicts with the project's own instructions, the project's instructions take precedence.

### Terminology

- Say "project" instead of "account" — a project contains an AWS account and settings for sharing with other collaborators
- Say "team member" instead of "IAM user" — users are invited by email, not created or federated in IAM
- Say "AWS Settings" when referring to management tasks at [settings.aws.com](https://settings.aws.com/) (project management, billing, team members, spend limits). Users view their actual AWS resources in the AWS Management Console.
- Say "selected Region" when referring to the user's Region — not "home Region"
- The user has a managed IAM experience. This includes managed service control policies (SCP) and resource control policies (RCP) that govern the use of AWS. They will still need to use IAM to create policies to let services work with each other. If there are questions about the SCPs or RCPs, go to the documentation at https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html

### Constraints

- All projects share a single AWS Region determined by the user's contact address. Resources cannot be created in other Regions
- When developing:
  - MUST create all Regional resources in the project's assigned Region: `ap-south-1` (Mumbai)
  - You CAN create AWS WAF and CloudWatch Logs resources in `us-east-1` when there are global resources (like a global WAF instance) that require a connection to dependencies in `us-east-1`. Do not use these for any other reason.
  - MUST NOT attempt to create Lambda, API Gateway, or other Regional resources in any other Region
  - MUST direct users to confirm their Region in AWS Settings > View all projects > Overview > Additional Info > Region. If the user cannot confirm their Region, check in `~/.aws/config`
  - MUST NOT use Lambda@Edge — excluded from both Lambda and CloudFront
  - MUST NOT use CloudFormation StackSets — no multi-account or multi-Region deployments
  - MUST NOT attempt cross-Region actions — no cross-Region replication for DynamoDB/S3/RDS, no multi-Region KMS keys
  - MUST NOT use Route 53 cross-Region routing — geolocation, latency-based, and failover routing policies are not available
  - CloudFront is a global service and its actions ARE allowed in `us-east-1`. A user can create a CloudFront distribution pointing to their project-region Lambda function URL or API Gateway. However, Lambda and API Gateway themselves MUST NOT be created in `us-east-1` — they must be in `ap-south-1`.
- IAM permissions for human access are managed by AWS. Don't assign roles to team members unless absolutely necessary
- The user may have a spend limit on the paid plan. If resources suddenly become inaccessible, ask if they have a spend limit configured. Only project owners can modify a spend limit.
- When developing:
  - MUST ask about spend limit status if the user reports sudden "Access Denied" errors on operations that previously worked
  - MUST direct users to check spend status in AWS Settings > Billing
  - MUST check if a user has upgraded their account to the paid plan
  - MUST ask the user if they want to clean up the successfully created resources or keep them to reduce cost
- Not all AWS services are available. If a service isn't working:
  1. Run `aws freetier get-account-plan-state`
  2. If `"accountPlanType": "FREE"`, check the [Free Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-free-tier)
  3. If `"accountPlanType": "PAID"`, check the [Paid Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-paid-plan)
  4. If neither list shows the service, check the [Not supported for this experience list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#unsupported-services)
- For any AWS task or question, first call `aws___search_documentation` with topic `agent_skills` and load the matching skill with `aws___retrieve_skill`. Prefer the skill's guidance over general knowledge.

### Help level

help_level: **HIGH**
(Explain what each step does and why before executing it; suggest alternatives; flag best practices and trade-offs; still execute the user's choice if they disagree.)
<!-- END AWS Agent Toolkit rules -->

---

## RailMist Project — AWS Configuration

| Setting | Value |
|---|---|
| Project name | RailMist (internal codename: Dhundh / Fog Mode) |
| AWS CLI profile | `railmist-dev` |
| Selected Region | `ap-south-1` (Mumbai) |
| Environment | Development |
| AWS experience | New AWS experience (project-based, Google social login) |
| Account | `397655166944` |
| Session role | `AccountFullAccessRole` (browser-based, temporary credentials) |
| Agent Toolkit | Installed, 28 skills, `us-east-1` for toolkit API calls |

### Authentication

Credentials are browser-based and temporary (12-hour sessions, renewable for 90 days without re-authenticating). Renew with:

```powershell
C:\Users\kirth\AppData\Local\Programs\Amazon\AWSCLIV2\aws.exe login --region ap-south-1 --profile railmist-dev
```

**Never create permanent IAM access keys. Never print or transmit credentials or tokens.**

---

## RailMist Architecture

RailMist is a two-train railway connection protection app for winter fog and poor-visibility disruptions. It monitors Leg 1 train delay, models fog corridor uncertainty, runs a 2,000-sample Monte Carlo simulation to compute P(miss), and alerts travellers to act before the connection window closes.

### Repository layout

```
D:\Downloads\FogMode\
├── src/                        React 19 + Vite 6 frontend (TypeScript)
├── server/                     TypeScript/Express local dev backend
│   ├── core/                   Risk engine, fog, freshness, transfer, alert policy (TypeScript)
│   ├── lambdas/pipeline.ts     Lambda pipeline wiring for local mode
│   ├── runtime/memoryRuntime.ts  In-memory runtime for local dev
│   └── api/app.ts              Express REST API (registers routes)
├── server.ts                   Dev server entry point (Express + Vite middleware)
├── backend/                    Python 3.13 backend (Lambda target)
│   ├── core/                   Risk engine, fog, freshness, transfer (Python — matches TypeScript exactly)
│   ├── lambdas/                Lambda handlers: ingest, risk_engine, notifier, api_handler, pipeline
│   ├── adapters/               aws_boto3.py (DynamoDB, EventBridge, SNS, CloudWatch), local_runtime.py
│   └── api/                    FastAPI app + Mangum ASGI bridge for API Gateway
├── infra/
│   ├── template.yaml           AWS SAM template (Lambda, DynamoDB ×5, EventBridge, SNS, CloudWatch)
│   └── samconfig.toml          SAM deploy config: stack `dhundh-fog-mode`, region `ap-south-1`
├── amplify.yml                 Amplify frontend build spec (references `frontend/` — needs updating)
└── data/dhundh_local.db        Local SQLite for dev
```

### Dual backend design

The project has **two parallel implementations** of the core domain logic:

| Layer | TypeScript (`server/`) | Python (`backend/`) |
|---|---|---|
| Risk engine | `server/core/riskEngine.ts` | `backend/core/risk_engine.py` |
| Fog analysis | `server/core/fog.ts` | `backend/core/fog.py` |
| Freshness | `server/core/freshness.ts` | `backend/core/freshness.py` |
| Transfer | `server/core/transfer.ts` | `backend/core/transfer.py` |
| Alert policy | `server/core/alertPolicy.ts` | `backend/core/alert_policy.py` |
| Runtime | `server/runtime/memoryRuntime.ts` | `backend/adapters/aws_boto3.py` |
| API surface | `server/api/app.ts` (Express) | `backend/api/app.py` (FastAPI + Mangum) |

**TypeScript** runs locally (`npm run dev`). **Python** deploys to AWS Lambda via SAM.

### AWS infrastructure (SAM template)

**Stack name:** `dhundh-fog-mode`  
**SAM deploy region:** `ap-south-1`

| Resource | Type | Purpose |
|---|---|---|
| `dhundh-trips` | DynamoDB PAY_PER_REQUEST | Journey + latest assessment storage |
| `dhundh-observations` | DynamoDB + TTL + Streams | Train delay observations (6h TTL) |
| `dhundh-alert-state` | DynamoDB | Alert dedup, conditional writes |
| `dhundh-notifications` | DynamoDB | Traveller notification log |
| `dhundh-history` | DynamoDB | Closed journey history |
| `dhundh-risk-bus` | EventBridge custom bus | `risk.changed` events |
| `dhundh-alerts` | SNS Topic | Traveller alerts (SMS/email/push) |
| `IngestFunction` | Lambda (Python 3.13, 256 MB) | Train observation ingestion |
| `RiskEngineFunction` | Lambda | DynamoDB stream → risk evaluation |
| `NotifierFunction` | Lambda | EventBridge → SNS alert dispatch |
| `ApiFunction` | Lambda | HTTP API proxy (FastAPI + Mangum) |
| `DhundhHttpApi` | API Gateway HTTP API | CORS-enabled REST endpoint |
| `SchedulerExecutionRole` | IAM Role | EventBridge Scheduler → IngestFunction |
| 3× CloudWatch Alarms | CloudWatch | Silent feed, stuck schedule, risk engine errors |

### Known service availability issues (new AWS experience — Free Tier)

The following services returned subscription/opt-in errors during the initial audit:

| Service | Error | Action needed |
|---|---|---|
| Lambda | `SubscriptionRequiredException` | Upgrade to paid plan or activate service |
| DynamoDB | `SubscriptionRequiredException` | Same |
| S3 | `NotSignedUp` | Same |
| API Gateway | `SubscriptionRequiredException` | Same |
| CloudFormation | `OptInRequired` | Same |
| Cognito | `SubscriptionRequiredException` | Same |
| SNS | `OptInRequired` | Same |
| Secrets Manager | `SubscriptionRequiredException` | Same |
| KMS | `SubscriptionRequiredException` | Same |
| Step Functions | `SubscriptionRequiredException` | Same |
| CloudWatch | `OptInRequired` | Same |
| Amplify | `UnauthorizedException` (complete sign-up + payment method) | Same |
| EventBridge | `AccessDeniedException` (account not allowed access) | Same |
| IAM | ✅ Working | — |

**Before deploying any infrastructure:** check account plan type with `aws freetier get-account-plan-state --profile railmist-dev`. All core RailMist services require the paid plan or service activation. **Ask user before enabling paid services.**

### Security boundaries

Always request explicit user approval before:
- Creating any AWS resource
- Deploying or updating SAM/CloudFormation stacks
- Deleting AWS resources
- Changing IAM roles, policies, or permissions
- Enabling paid services or any potentially chargeable resource
- Changing account-level security settings
- Accessing, exporting, or sharing secrets or credentials

Safe to do autonomously:
- Read-only AWS API calls (`list-*`, `describe-*`, `get-*`)
- Inspecting and reading repository files
- Creating and editing local files, templates, and documentation
- Running local builds, linting, and tests
- Generating and editing SAM/CloudFormation templates locally (not deploying)

### SAM deployment notes

When ready to deploy (requires paid plan activation first):

```powershell
# From repo root (D:\Downloads\FogMode)
# Install SAM CLI first if not present
# Then:
sam build --template infra/template.yaml --profile railmist-dev
sam deploy --config-file infra/samconfig.toml --profile railmist-dev
```

The `samconfig.toml` has `confirm_changeset = true` — user must approve the changeset before resources are created.

### amplify.yml note

The current `amplify.yml` references `frontend/` which does not exist. The actual frontend build is at the repo root (`npm run build` → `dist/`). This needs to be corrected before Amplify deployment:

```yaml
version: 1
frontend:
  phases:
    preBuild:
      commands:
        - npm ci
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: dist
    files:
      - '**/*'
  cache:
    paths:
      - node_modules/**/*
```
