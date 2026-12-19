# RailMist

> **Protect Your Connection. Travel With Confidence.**

**RailMist** is an intelligent two-train railway connection protection system built to help passengers travelling on connecting trains during winter fog and poor-visibility disruptions.

---

## Problem Statement & Existing System Limitations

Traditional railway tracking apps only report where a single train is right now. During winter fog:
- Updates can go **silent or stale** while delays continue to accumulate.
- Connecting train buffers shrink unpredictably due to platform changes, station overbridge distance, luggage, elderly walking pace, or wheelchair assistance requirements.
- Naive rule-based alerts (e.g., *"alert if Train 1 is >15 min late"*) trigger noisy false alarms when a buffer is safe, or miss silent-feed risks entirely when updates stop arriving.

## Proposed Solution & Novel Features

RailMist monitors the **connection margin** between Leg 1 (inbound) and Leg 2 (connecting), rather than isolated train positions:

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

- **Application:** React 19, TypeScript 5.7, Vite 6
- **Local API:** Express and TypeScript risk, replay, and alert modules under `server/`
- **Offline support:** Service worker shell caching and local journey snapshots

> **Runtime status:** The root app uses a local in-memory runtime. It is not connected to a live railway feed or live AWS services. Example journey details and replay scenarios are illustrative; risk and alternative-train results use the existing application logic.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`. The local Express server serves the Vite app and API.

## Validation

```bash
npm test
npm run build
```

The repository also contains an earlier Python/React implementation under `FogMode/`; the active RailMist app is the repository root.
