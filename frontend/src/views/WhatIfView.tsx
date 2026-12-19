import { useState } from 'react';
import { api } from '../api/client';
import type { JourneyDetailResponse, RiskAssessment } from '../api/types';
import { StateBadge } from '../components/StateBadge';

export function WhatIfView({
  detail,
  isOffline,
}: {
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
}) {
  const baseline = detail?.latest_assessment || null;
  const [leg1Delay, setLeg1Delay] = useState(
    Math.round(baseline?.leg1_expected_delay_minutes ?? 12)
  );
  const [leg2Delay, setLeg2Delay] = useState(
    Math.round(baseline?.leg2_expected_delay_minutes ?? 0)
  );
  const [transferAdj, setTransferAdj] = useState(0);
  const [obsAge, setObsAge] = useState(3);
  const [leg2Platform, setLeg2Platform] = useState(detail?.journey.leg2.platform || '4');
  const [leg2Verified, setLeg2Verified] = useState(
    detail?.journey.leg2.platform_verified ?? true
  );

  const [simulated, setSimulated] = useState<RiskAssessment | null>(null);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!detail) {
    return (
      <div className="card">
        <h2 className="section-title">What-If Journey Simulator</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select or create a journey first to run What-If scenarios using the shared Monte Carlo risk engine.
        </p>
      </div>
    );
  }

  async function handleRun() {
    if (!detail) return;
    setRunning(true);
    setErr(null);
    try {
      const res = await api.runWhatIf(detail.journey.journey_id, {
        leg1_delay_minutes: leg1Delay,
        leg2_delay_minutes: leg2Delay,
        transfer_adjustment_minutes: transferAdj,
        observation_age_minutes: obsAge,
        leg2_platform_override: leg2Platform.trim() || null,
        leg2_platform_verified_override: leg2Verified,
      });
      setSimulated(res.simulated);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  }

  const deltaPct =
    baseline && simulated
      ? Math.round((simulated.p_miss - baseline.p_miss) * 100)
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">What-If Journey Simulator</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Runs the exact 2,000-sample Monte Carlo engine without modifying the active journey or firing alerts.
            </p>
          </div>
          <span className="pill pill-sim">Non-Mutating Simulation</span>
        </div>

        <div className="field-grid" style={{ marginTop: 14 }}>
          <div className="field">
            <label htmlFor="wif-l1">Leg 1 Delay: {leg1Delay} min</label>
            <input
              id="wif-l1"
              type="range"
              min={0}
              max={90}
              value={leg1Delay}
              onChange={(e) => setLeg1Delay(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="wif-l2">Leg 2 Delay: {leg2Delay} min</label>
            <input
              id="wif-l2"
              type="range"
              min={0}
              max={60}
              value={leg2Delay}
              onChange={(e) => setLeg2Delay(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="wif-tr">Transfer Adjust: {transferAdj >= 0 ? `+${transferAdj}` : transferAdj} min</label>
            <input
              id="wif-tr"
              type="range"
              min={-10}
              max={25}
              value={transferAdj}
              onChange={(e) => setTransferAdj(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="wif-age">Observation Age: {obsAge} min {obsAge >= 12 ? '(Stale)' : ''}</label>
            <input
              id="wif-age"
              type="range"
              min={0}
              max={35}
              value={obsAge}
              onChange={(e) => setObsAge(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="wif-pf">Leg 2 Platform Override</label>
            <input
              id="wif-pf"
              value={leg2Platform}
              onChange={(e) => setLeg2Platform(e.target.value)}
            />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={leg2Verified}
                onChange={(e) => setLeg2Verified(e.target.checked)}
              />
              Platform verified
            </label>
          </div>
        </div>

        {err && <p style={{ color: '#b91c1c', marginTop: 10 }}>{err}</p>}

        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 14 }}
          disabled={running || isOffline}
          onClick={handleRun}
        >
          {running ? 'Running 2,000 Monte Carlo Trials...' : 'Recalculate Risk (What-If)'}
        </button>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="section-header">
            <h3 style={{ margin: 0 }}>Current Active Baseline</h3>
            {baseline && <StateBadge state={baseline.state} />}
          </div>
          {baseline ? (
            <div style={{ marginTop: 12 }}>
              <div className="hero-number tabular">{Math.round(baseline.p_miss * 100)}%</div>
              <p className="muted">{baseline.headline}</p>
              <div className="muted tabular">
                Transfer: {baseline.transfer.min_minutes}–{baseline.transfer.max_minutes} min ·
                Margin p50: {baseline.margin_p50_minutes} min
              </div>
            </div>
          ) : (
            <p className="muted">No baseline evaluation yet.</p>
          )}
        </section>

        <section className="card">
          <div className="section-header">
            <h3 style={{ margin: 0 }}>What-If Outcome</h3>
            {simulated && <StateBadge state={simulated.state} />}
          </div>
          {simulated ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <div className="hero-number tabular">{Math.round(simulated.p_miss * 100)}%</div>
                {deltaPct !== null && (
                  <span className="pill pill-neutral tabular">
                    {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs baseline
                  </span>
                )}
              </div>
              <p className="muted">{simulated.headline}</p>
              <div className="muted tabular">
                Transfer: {simulated.transfer.min_minutes}–{simulated.transfer.max_minutes} min ·
                Margin p50: {simulated.margin_p50_minutes} min · Label: {simulated.data_label}
              </div>
              <ul className="why-list">
                {simulated.why_factors.slice(0, 4).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>
              Adjust sliders above and click Recalculate Risk to compare outcomes.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
