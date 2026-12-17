# System Architecture — Dhundh – Fog Mode

## High-Level Architecture (Local Emulator & Planned AWS Target)

Dhundh separates **pure domain risk math** (`backend/core/`), **runtime persistence/event adapters** (`backend/adapters/`), **event-driven handlers** (`backend/lambdas/`), **railway data providers** (`backend/providers/`), and the **React PWA frontend** (`frontend/`).

```mermaid
flowchart LR
    UI["React + TypeScript PWA"] -->|"REST /api/*"| API["FastAPI / ApiFunction (Mangum)"]
    API -->|"Create / Edit / Arm / Disarm"| RT["DhundhRuntime Port"]
    RT -->|"Local Mode"| SQLite["LocalDhundhRuntime (SQLite)"]
    RT -->|"AWS Mode (when deployed)"| AWS["DynamoDB + EventBridge + SNS + CloudWatch"]

    Ingest["ingest.py (IngestFunction)"] -->|"Store Leg/Corridor Obs + TTL"| RT
    Ingest -->|"Trigger Evaluation"| Risk["risk_engine.py (RiskEngineFunction)"]
    Risk -->|"2,000-Sample Monte Carlo"| Core["backend/core/risk_engine.py"]
    Core -->|"RiskAssessment + Decision Explanation"| Risk
    Risk -->|"Emit risk.changed"| Bus["EventBridge Bus"]
    Bus -->|"Route risk.changed"| Notifier["notifier.py (NotifierFunction)"]
    Notifier -->|"Conditional Put + Dedupe"| RT
    Notifier -->|"Publish Alert"| SNS["Local SNS Log / Amazon SNS"]
```

## End-to-End Evaluation Workflow

```mermaid
flowchart TD
    A["Train / Platform / Corridor Observation"] --> B["Freshness Assessment (Live / Estimated / Stale)"]
    B --> C["Fog Corridor Analysis (CLEAR / MODERATE / DENSE / SEVERE)"]
    C --> D["Transfer Time Distribution (Layout + Platform + Elderly/Luggage/Wheelchair/Walking Speed)"]
    D --> E["2,000-Sample Monte Carlo: P(A1 + T > D2 - c)"]
    E --> F["State Classification: CALM / WATCH / ACT / UNKNOWN"]
    F --> G["Cost-Based Policy + 15-pt Hysteresis + Dedup Key"]
    G -->|"Should Notify"| H["Conditional Write on alert_state -> Publish Alert"]
    G -->|"Gated / Duplicate"| I["Suppress Repeat Notification"]
    E --> J["Rank Alternative Trains (Catch Prob, Wait, Arrival, Verified Platform)"]
```

## Module Layout

| Layer | Directory / Files | Responsibility |
| --- | --- | --- |
| Domain & Math | `backend/core/` | Models, freshness, transfer, fog, risk engine, alert policy, alternatives, decision explanation |
| Data Providers | `backend/providers/` | Provider port, `SimulationReplayProvider`, `ManualIngestProvider`, `IndianRailwaysLiveStubProvider` |
| Persistence & Bus | `backend/adapters/` | `DhundhRuntime` protocol, SQLite local emulator, `AwsBoto3Runtime`, JSON/DDB serialization |
| Serverless Handlers | `backend/lambdas/` | `ingest.py`, `risk_engine.py`, `notifier.py`, `pipeline.py`, `api_handler.py` |
| Replay Engine | `backend/replay/` | `ananya_winter_fog` and `platform_shift_wheelchair` deterministic scenarios + naive benchmark |
| Web API | `backend/api/` | FastAPI routes (`app.py`) and Pydantic validation (`schemas.py`) |
| Frontend PWA | `frontend/src/` | 9 responsive views, SVG charts, EN/HI translations, Service Worker & `localStorage` offline fallback |
| Infrastructure | `infra/` | AWS SAM `template.yaml`, `samconfig.toml`, root `amplify.yml`, `requirements.txt` |
