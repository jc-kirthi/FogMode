# Dhundh – Fog Mode

> **Don't track the train. Protect the connection.**

**Dhundh – Fog Mode** is an intelligent two-train railway connection protection system built to help passengers travelling on connecting trains during winter fog and poor-visibility disruptions.

---

## Problem Statement & Existing System Limitations

Traditional railway tracking apps only report where a single train is right now. During winter fog:
- Updates can go **silent or stale** while delays continue to accumulate.
- Connecting train buffers shrink unpredictably due to platform changes, station overbridge distance, luggage, elderly walking pace, or wheelchair assistance requirements.
- Naive rule-based alerts (e.g., *"alert if Train 1 is >15 min late"*) trigger noisy false alarms when a buffer is safe, or miss silent-feed risks entirely when updates stop arriving.

## Proposed Solution & Novel Features

Dhundh monitors the **connection margin** between Leg 1 (inbound) and Leg 2 (connecting), rather than isolated train positions:

1. **2,000-Sample Monte Carlo Risk Engine:** Estimates `P(miss) = Pr[A1 + T > D2 - c]` and connection margin percentiles (`p10`, `p50`, `p90`), including cases where a Leg 2 delay saves the connection.
2. **Data Freshness & Stale-Feed Safety:** Stamps every metric as `Live` (<= 6 min), `Estimated` (6–12 min or corridor heuristic), or `Stale` (>= 12 min or missing). Never reassures `CALM` on stale data; switches to `UNKNOWN` or escalates to `ACT` (`>= 65%` under severe corridor collapse).
3. **Traveller- & Layout-Aware Transfer Estimation:** Models station layout (`small_overbridge`, `major_junction_overbridge`, `subway_escalator`, `terminal_concourse`), verified vs. unverified platforms, elderly pace, luggage count/weight, wheelchair ramps/lifts, and walking speed (`slow`, `normal`, `brisk`).
4. **Fog Corridor Intelligence:** Analyses upstream trains on the same corridor (`CLEAR`, `MODERATE_FOG`, `DENSE_FOG`, `SEVERE_FOG`) to apply delay drift and widen Monte Carlo uncertainty as observations age.
5. **Cost-Based Alert Policy & Conditional-Write Deduplication:** Separates `CALM`, `WATCH`, `ACT`, and `UNKNOWN` with configurable thresholds (15% / 50%, or 42% early threshold), 15-point hysteresis, and optimistic-locked deduplication keys.
6. **Smart Connection Rescue & Verified Platform Gating:** Ranks backup trains by catch probability, wait time, and arrival time, and **never displays unverified platform numbers**.
7. **Non-Mutating What-If Simulator & Scenario Comparison:** Lets passengers test Leg 1/2 delays, transfer time changes, feed staleness, platform overrides, and fog severity overrides, and pin multiple scenarios side-by-side without mutating active journey state.
8. **Plain-Language Decision Explanation Engine:** Breaks down received inputs, freshness, delays, transfer range, margin, fog multiplier, and next action transparently.
9. **Bilingual UI (English / हिंदी) & Offline PWA Protection:** Caches static app shell via Service Worker (`sw.js`) and persists last known journey snapshots in `localStorage` with explicit `Stale · Offline` indicators.

---

## Technology Stack

- **Backend:** Python 3.12+, FastAPI, Pydantic, SQLite local emulator (`LocalDhundhRuntime`), Pytest
- **Frontend:** React 19, TypeScript 5.7, Vite 6, SVG charts, PWA (`manifest.webmanifest` + `sw.js`)
- **Planned AWS Serverless Architecture:** Amazon EventBridge (Scheduler + Bus), AWS Lambda (`ingest`, `risk_engine`, `notifier`, `api_handler`), Amazon DynamoDB (Streams + TTL + Conditional Writes), Amazon SNS, API Gateway (HTTP API), AWS Amplify, Amazon CloudWatch

> **Honest Runtime Status:** Dhundh currently runs in **local SQLite emulator mode** (`runtime_mode = local_sqlite_emulator`, `aws_live = false`). It is **not** connected to live AWS services or a live railway feed; all replay and manual-feed scenarios are explicitly labelled as simulated.

---

## Quick Start (Local Development)

### 1. Backend
```bash
pip install -r backend/requirements.txt
uvicorn backend.api.app:app --reload --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/*` and `/health` to `http://127.0.0.1:8000`.

---

## Documentation Index

- [Architecture & Workflows](docs/ARCHITECTURE.md)
- [Backend API Reference](docs/API_REFERENCE.md)
- [Database Schema (SQLite & DynamoDB)](docs/DATABASE_SCHEMA.md)
- [Risk Engine Mathematical & Policy Guide](docs/RISK_ENGINE.md)
- [Local Setup & Testing Guide](docs/LOCAL_SETUP_AND_TESTING.md)
- [AWS SAM Deployment Guide](docs/AWS_DEPLOYMENT.md)
- [Demo Scenario Guide & Limitations](docs/DEMO_GUIDE.md)
