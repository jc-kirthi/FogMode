# Demo Scenario Guide, Limitations & Future Scope

## 1. Demo Walkthrough

### Scenario A — Ananya's Winter Fog Night (`ananya_winter_fog`)
- **Route:** `12301 Howrah Rajdhani (Sim)` (NDLS -> CNB) connecting to `12419 Gomti Express (Sim)` (CNB -> LKO), 25-minute scheduled buffer, elderly traveller with 2 heavy bags.
- **Step 0 (20:50):** `CALM` (~6% miss risk).
- **Step 1 (21:05):** Leg 1 +12m, Leg 2 +10m -> `WATCH` (~40% miss risk); first `WATCH` alert sent.
- **Step 2 (21:20):** Feed silent 14m -> `UNKNOWN` (stale data never hidden behind `CALM`).
- **Step 3 (21:30):** Feed silent 24m + 2 corridor trains 40+ min late (`SEVERE_FOG`) -> `ACT` (~76% miss risk) recommending verified backup `12004 Lucknow Shatabdi Backup (Sim)` (22:50, PF 4).
- **Step 4 (21:32):** Duplicate retry tick -> deduplicated (`3` total notifications vs naive threshold blind spots).

### Scenario B — Platform Shift with Wheelchair Transfer (`platform_shift_wheelchair`)
- **Step 0 (18:55):** Same verified platform `PF 4 -> PF 4` -> `CALM`.
- **Step 1 (19:05):** Leg 2 shifts to `PF 9` requiring wheelchair ramp/lift overbridge -> jumps immediately to `ACT` and dispatches alert.

### Interactive Features to Highlight
1. **What-If Simulator + Scenario Comparison:** Vary Leg 1/2 delays, transfer adjustment, observation age, platform, and fog severity (`SEVERE_FOG`), then click **Pin Scenario to Comparison** to compare Scenario A/B/C side-by-side without mutating the active journey.
2. **Smart Connection Rescue (`Alternative Trains`):** Check 2–3 backup trains to compare catch probability, wait time, arrival time, and verified platform gating (`14123` hides unverified PF 7).
3. **Decision Explanation (`Connection Risk`):** Walk through the transparent rule + Monte Carlo breakdown.
4. **Bilingual Hindi Support & Mobile PWA:** Toggle `हिंदी` in the topbar and resize to mobile (`390px`) to show the bottom navigation bar and offline cache fallback.

---

## 2. Known Limitations & Future Scope

- **No Live Railway Feed Connected:** No free, unauthenticated official Indian Railways live running-status API is connected. Live integration requires an authorized CRIS/NTES partner agreement or licensed commercial aggregator via `backend/providers/replay_provider.py` (`IndianRailwaysLiveStubProvider`).
- **Local Runtime vs. AWS:** Alerts are recorded in `LOCAL_SNS_RUNTIME` locally; real SNS SMS/email/push delivery requires deploying `infra/template.yaml` to AWS.
- **No Automated Ticket Rebooking:** Dhundh provides advisory connection rescue only and never books, modifies, or cancels railway tickets.
- **Heuristic Corridor Priors:** Fog drift and spread parameters are transparent heuristics rather than a trained ML model on multi-year railway telemetry.
- **Future Scope:** Authorized NTES/IRCTC feed polling, live station crowd/escalator outage feeds, multi-passenger group profiles, and deployed AWS EventBridge + SNS end-to-end telemetry.
