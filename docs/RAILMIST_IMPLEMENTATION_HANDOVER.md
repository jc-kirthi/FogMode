# RailMist Implementation Handover

## 1. Project Overview

RailMist is a two-train railway connection protection application. It models transfer feasibility and connection risk, including fog/corridor effects, train observation freshness, traveller profiles, alternatives, replay/what-if simulation, and alerts. It is not a live railway feed.

## 2. Synchronization and Kiro Handover

- Repository confirmed as `D:\Downloads\FogMode`.
- Active branch: `main`.
- Local `main` was clean and aligned with `origin/main` before/after fetch.
- HEAD: `39830e3 Implement RailMist backend foundation`.
- Kiro handover: `.kiro/steering/railmist-aws.md`.
- The Kiro document identifies the root TypeScript application as active and the Python/FastAPI implementation as the AWS/SAM target. It also identifies a dual-backend design and deployment prerequisites.

## 3. Current Architecture

### Active local application

- React 19, TypeScript, and Vite frontend.
- Express/TypeScript local API under `server/`.
- In-memory runtime for local development.
- Vite middleware in development and static `dist` serving in production.
- PWA shell caching and local journey snapshots.

### AWS-oriented implementation

- Python 3.13/FastAPI backend under `backend/`.
- Mangum/FastAPI Lambda target.
- SAM template under `infra/template.yaml`.
- DynamoDB, EventBridge, SNS, API Gateway, Lambda, and CloudWatch resources are declared.
- The repository contains parallel TypeScript and Python domain implementations; they must remain behaviorally aligned.

### Repository layout

`src/` is the frontend, `server/` is the active local TypeScript backend, `backend/` is the Python/AWS backend, `infra/` contains SAM infrastructure, `tests/` contains frontend tests, and `FogMode/` is a legacy duplicate that was not modified.

## 4. Existing Functionality

- Journey creation, editing, selection, arming, disarming, and history.
- 2,000-sample Monte Carlo connection-risk assessment.
- Freshness/staleness handling and simulated/live source labeling.
- Traveller and station-layout-aware transfer estimation.
- Corridor/fog intelligence.
- Alternative train ranking with verified-platform gating.
- What-if and replay/simulation flows.
- Offline cached journey snapshots and PWA shell.
- English/Hindi UI.
- TypeScript and Python backend implementations.

## 5. Previous Kiro Handoover

The steering file describes RailMist's intended architecture, AWS region/profile context, dual backend design, SAM resources, known AWS plan/service availability issues, and security boundaries. It also notes that `amplify.yml` had referenced a nonexistent `frontend/` directory; the root `amplify.yml` is now correctly configured for the root Vite build.

## 6. Audit Findings

### Repository/configuration

- Root `main` is clean and synchronized.
- Amplify configuration now builds the root application into `dist`.
- Historical datasets are not automatically presented as live feeds.
- The legacy nested `FogMode/` duplicate should remain untouched.

### Frontend

- Frontend builds and focused tests pass.
- UI clearly includes simulation/manual-feed states in many views.
- API response/type integration should remain periodically checked as routes evolve.
- Browser notification and SNS controls include local demos rather than implying actual AWS delivery.

### Backend

- Local Express and AWS Python implementations provide substantial route coverage.
- Core TypeScript and Python logic is duplicated by architecture, creating drift risk.
- Ingestion routes were previously unauthenticated. Local mode remains usable, while production/AWS-mode ingestion now requires `RAILMIST_INGEST_API_KEY` via `x-railmist-ingest-key`.

### AWS

- SAM template is not evidence of a deployed or verified AWS application.
- AWS deployment must remain behind explicit approval.
- Cognito and a complete authenticated API policy are not established in the inspected implementation.
- The template's Python Lambda architecture should not be mixed with a separate TypeScript Lambda deployment unless explicitly reconciled.

## 7. Identified Bugs and Risks

P0:

- Production ingestion endpoints must not be unauthenticated.
- Live railway status must not be represented without an authorized/licensed provider.
- AWS deployment claims must require deployed-resource verification.
- Secret handling must not rely on credentials or keys being printed or committed.

P1:

- Preserve TypeScript/Python behavioral parity and add cross-runtime contract tests.
- Continue API/response-schema compatibility checks.
- Strengthen input validation and error behavior on both runtimes.
- Define authenticated end-user/API Gateway access rather than broad CORS-only protection.

P2/P3/P4:

- AWS deployment readiness, observability, persistence hardening, and maintainability.
- UI/UX/accessibility review and responsive behavior.
- Performance/scalability and generated-artifact cleanup.

## 8. Implementation Status

Completed local hardening:

- Production/AWS ingestion authorization guard added to Express and FastAPI.
- Python ingestion auth regression test added.

Not yet completed:

- Full end-to-end live-provider integration (requires authorized/licensed source).
- Cognito/API authentication integration.
- AWS deployment and verification.
- Full cross-runtime parity suite.
- Complete P0/P1/P2/P3/P4 audit backlog.

## 9. Prioritized Roadmap

### Batch 1 — Repository and configuration

Status: root repository synchronized; amplify root build fixed; environment/auth assumptions documented.

### Batch 2 — Backend correctness
In progress/completed locally: Python journey update, assessments, providers, and history-detail routes were added to align with frontend/Express contracts; What-If fog override support was added; walking-speed propagation and cross-runtime transfer parity coverage was added. Contract/auth/lifecycle tests remain subject to validation.

### Batch 3 — Frontend integration
Online armed-journey polling uses a 30-second interval with an in-flight guard, and stops for offline/disarmed/unmounted states. Journey edit fields are not synchronized over active polling while an edit is in progress. Remaining UX audit items include broad loading-state consistency and production-facing hardcoded demo cleanup.

### Batch 5 — Frontend UX hardening

Initial application loading, retry, and failure feedback was added to the application shell. The journey creation form no longer silently pre-populates production-facing train IDs/names/stations or passenger/demo assumptions; required journey identity fields are validated before submission. Polling overlap protection and edit preservation safeguards were retained. Screen-by-screen loading/empty/error consistency and React interaction tests remain future frontend work.

Screens audited: Dashboard, My Journey/creation/editing, connection-risk/explanation surfaces, alternatives, notifications, What-If, replay/telemetry, and provider/system status surfaces.

Validation for this pass:

- `npm test`: 4/4 passed.
- `npm run build`: passed.
- `python -m pytest backend/tests -v`: 22/22 passed.
- `git diff --check`: passed.

Remaining frontend gaps: full screen-by-screen loading/empty/error retry standardization, React interaction tests (the repository currently lacks a DOM/React test harness), and broader audit cleanup of explicitly demonstration-only defaults and alerts.

### Batch 5 screen audit checklist

| Screen | Loading | Empty | Error | Offline | Retry |
|---|---|---|---|---|---|
| Dashboard | Application-shell initial load | No active journey assessment state | Application-shell/API error banner | Cached snapshot/offline banner | Initial-load retry |
| My Journey | Submission busy state | Create form with required fields | Inline form/API errors | Offline actions remain gated/communicated | Safe form retry after corrected input |
| Risk assessment | Detail refresh/loading conventions | No journey/assessment empty state | Shell/API error | Cached snapshot | Application refresh/retry |
| Alternatives | AsyncState refresh indicator | No backup trains attached state | Refresh error with retry | Offline state | Alternatives refresh |
| Alerts/notifications | API request pending; no dedicated spinner in all cases | Filter/no-notification empty copy | Alert/telemetry error with retry | Offline AsyncState | Notification refresh |
| What-If | Running simulation indicator | Baseline unavailable copy | Inline error with retry | Offline state/control disable | Run/retry |
| Replay | Replay control busy state | Scenario availability handled | Replay action errors depend on parent shell | Not a provider connection | Replay controls |
| Provider health | Registry response loading via initial app refresh | N/A: registry should always exist | Registry fetch fallback/error | Offline/cached | Initial app refresh |

Demonstration-data audit: replay/scenario train names and values are simulation fixtures and are labelled by replay/simulation UI. Local browser notification previews are explicitly labelled demos. Provider status is registry/configuration health, not live railway status; configuration alone is not reported as connected until an authorized adapter exists. The active journey form no longer pre-populates production-facing train/journey values.

React component test setup: the active project has Node-based frontend core tests and no DOM/React test harness. Adding jsdom/happy-dom plus React Testing Library would add dependencies and configuration; it was not introduced for this pass. Pure UX-state and offline-cache regressions remain in the existing Node test suite.

### Batch 4 — Railway provider foundation

Provider-neutral contracts are present for TypeScript and Python, including provider health, normalized observations, malformed/missing/stale handling, timeout helpers, and mock-provider tests. No authorized live provider is connected or claimed.

### Batch 4 — Railway data integration

Blocked by licensed/authorized live provider; clearly preserve simulated/manual status until available.

### Batch 5 — Risk intelligence

Core implementation exists; add cross-runtime comparison and edge-case tests.

### Batch 6 — AWS architecture

Keep Python SAM target as AWS implementation; reconcile or document TypeScript as local-only. Complete IAM, secrets, Cognito/API policy, and observability review.

Master AWS integration status:

- Python/FastAPI/Mangum selected as the AWS production backend target.
- TypeScript/Express remains local development and contract-preservation implementation.
- SAM template now includes Cognito, private S3, and assessment-history table resources; environment parameters and outputs were added.
- AWS runtime refuses silent fallback to local storage when required AWS configuration is absent.
- AWS assessment writes now include dedicated assessment-history persistence.
- SAM CLI is unavailable in the current environment and AWS CloudFormation validation is blocked by `OptInRequired` for `railmist-dev`.
- No AWS resources were created or deployed.
- Added authenticated observation ownership enforcement and owned-history filtering.
- Added scheduled-monitor orphan/disarmed cleanup and notifier SNS-failure in-app fallback.
- Added mocked Cognito auth-gate component tests and Vitest harness.
- Added Cognito subject ownership enforcement and cross-user regression coverage.
- AWS journey listing target uses owner GSI; local runtime filters owner.
- Backend S3 historical dataset upload/presigned-download operations and tests added.
- Local SAM CLI and cfn-lint validation available; template is valid locally.

### Batch 7 — Testing/hardening

Run root tests/build and Python tests; expand API and cross-runtime coverage.

### Batch 8 — Final readiness

Complete deployment/runbook and known-limitations/acceptance documentation after local validation.

## 10. AWS Architecture Decisions

- Do not create duplicate deployed implementations.
- The Python/FastAPI/SAM path is the declared AWS target.
- Regional resources should remain in `ap-south-1` as documented; no deployment was performed.
- `RAILMIST_INGEST_API_KEY` may protect ingestion locally via environment variables, but a deployed secret should be provisioned through a secret manager/secure parameter mechanism rather than committed or exposed.
- Cognito/API authorization, provider authentication, SNS delivery, and account/service activation require separate deployment planning and approval.

## 11. Testing and Validation Strategy

Executed:

- `npm test`: 3 frontend tests passed.
- `npm run build`: production build passed.
- `python -m pytest backend/tests -q`: 17 Python tests passed after ingestion-auth hardening.

Both suites and the production build passed after the ingestion-auth changes. Python emitted existing pytest-asyncio and httpx deprecation warnings.

## 12. External Dependencies and Blockers

- Authorized CRIS/NTES or licensed live railway provider.
- AWS project/payment/service activation and credentials for account operations.
- Cognito/API design and secret-management decision.
- AWS deployment/changeset approval.

## 13. Completion and Acceptance Criteria

Local completion requires:

- Clean synchronized repository.
- Passing frontend tests and build.
- Passing Python tests.
- Documented and tested API contracts.
- Simulated data clearly labeled.
- Ingestion auth behavior tested.
- No claimed AWS deployment without deployed verification.

AWS deployment readiness additionally requires template validation, IAM/security review, authenticated API/provider ingestion, secret configuration, observability, and an approved changeset/deployment.
