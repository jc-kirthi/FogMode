# Local Setup & Testing Guide

## 1. Prerequisites

- Python 3.12+ (tested with Python 3.12.10)
- Node.js 20+ (tested with Node.js v22.20.0) & npm

## 2. Environment Configuration

Copy `.env.example` to `.env` if you want to customize runtime paths or CORS:

```bash
cp .env.example .env
```

Default local settings require **zero AWS credentials** (`DHUNDH_BACKEND_MODE=local`, SQLite at `data/dhundh_local.db`).

## 3. Running Locally

Start FastAPI backend:
```bash
pip install -r backend/requirements.txt
uvicorn backend.api.app:app --reload --host 127.0.0.1 --port 8000
```

Start React + Vite frontend:
```bash
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## 4. Running Automated Tests & Builds

### Backend Tests (Pytest)
```bash
python -m pytest -v
```
- `backend/tests/test_risk_engine.py` (11 unit tests): Monte Carlo sampling, freshness, transfer bounds, Leg 2 delay cushion, stale `UNKNOWN` vs `ACT`, hysteresis/dedup, verified platform gating, platform change, What-If, elderly threshold, walking speed, fog override, decision explanation.
- `backend/tests/test_api_and_pipeline.py` (7 API/integration tests): Full journey lifecycle, stale API handling, platform change API, `ananya_winter_fog` & `platform_shift_wheelchair` replay repeatability, conditional writes & TTL, Hindi profile & invalid journey rejection, journey `PATCH`, assessment timeline, history drill-down, and provider registry.

### Frontend Typecheck, Unit Tests & Production Build
```bash
cd frontend
npm run typecheck
npm test
npm run build
```

### Live End-to-End Verification Checklist
1. Start backend (`:8000`) and frontend (`:5173`).
2. Run **Ananya's Winter Fog** (`Run All`) and **Platform Shift** (`Step Replay -> Advance Next Update`) from Dashboard.
3. Verify all 9 views: `Dashboard`, `My Journey` (create, edit, arm, disarm), `Connection Risk`, `Alternative Trains` (rescue + compare), `What-If Simulator` (sliders, Severe Fog override, Pin Scenario), `Fog Intelligence` (uncertainty curve + platform change), `Notifications` (filters, read/unread, EventBridge trace), `Journey History` (Inspect drill-down), and `Passenger Profile` (walking speed, language).
4. Toggle `English` / `हिंदी` and test mobile layout at `390x844`.
