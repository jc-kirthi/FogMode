import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type {
  DecisionExplanation,
  FogSeverity,
  JourneyDetailResponse,
  RiskAssessment,
} from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { WhatIfComparisonChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';
import { AsyncState } from '../components/AsyncState';

interface PinnedScenario {
  id: string;
  label: string;
  leg1Delay: number;
  leg2Delay: number;
  transferAdj: number;
  obsAge: number;
  fogOverride: FogSeverity | '';
  platform: string;
  result: RiskAssessment;
  deltaPct: number | null;
}

export function WhatIfView({
  lang,
  detail,
  isOffline,
}: {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
}) {
  const copy = UI_COPY[lang];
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
  const [fogOverride, setFogOverride] = useState<FogSeverity | ''>('');

  const [simulated, setSimulated] = useState<RiskAssessment | null>(null);
  const [simExplanation, setSimExplanation] = useState<DecisionExplanation | null>(null);
  const [pinned, setPinned] = useState<PinnedScenario[]>([]);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setLeg1Delay(Math.round(detail?.latest_assessment?.leg1_expected_delay_minutes ?? 12));
    setLeg2Delay(Math.round(detail?.latest_assessment?.leg2_expected_delay_minutes ?? 0));
    setTransferAdj(0);
    setObsAge(Math.min(35, Math.round(detail?.latest_assessment?.leg1_freshness?.age_minutes ?? 3)));
    setLeg2Platform(detail?.journey.leg2.platform || '4');
    setLeg2Verified(detail?.journey.leg2.platform_verified ?? true);
    setFogOverride('');
    setSimulated(null);
    setSimExplanation(null);
    setPinned([]);
    setErr(null);
  }, [detail?.journey.journey_id, detail?.latest_assessment?.evaluated_at]);

  if (!detail) {
    return (
      <section className="panel">
        <h2 className="section-title">{copy.whatIfTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select or create a journey first to test What-If delay, transfer, and fog scenarios.
        </p>
      </section>
    );
  }

  async function handleRun() {
    if (!detail || running || isOffline) return;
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
        fog_severity_override: fogOverride || null,
      });
      setSimulated(res.simulated);
      setSimExplanation(res.simulated_explanation || null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  }

  function handlePinScenario() {
    if (!simulated) return;
    const label = `Scenario ${String.fromCharCode(65 + pinned.length)}`;
    setPinned((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${prev.length}`,
        label,
        leg1Delay,
        leg2Delay,
        transferAdj,
        obsAge,
        fogOverride,
        platform: leg2Platform.trim() || '—',
        result: simulated,
        deltaPct,
      },
    ]);
  }

  const deltaPct =
    baseline && simulated
      ? Math.round((simulated.p_miss - baseline.p_miss) * 100)
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <AsyncState
        error={err}
        onRetry={handleRun}
        offline={isOffline}
      />
      <section className="panel">
        <div className="header-row">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
              {copy.whatIfTitle}
            </h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Tests changes through the 2,000-sample risk engine without modifying your active journey or triggering alerts.
            </p>
          </div>
          <span className="meta-line">
            <span className="meta-tag-sim">SIMULATION · NON-MUTATING</span>
          </span>
        </div>

        <div className="field-grid" style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="wif-l1">
              Train 1 Delay: <strong className="tabular">{leg1Delay} min</strong>
            </label>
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
            <label htmlFor="wif-l2">
              Train 2 Delay: <strong className="tabular">{leg2Delay} min</strong>
            </label>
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
            <label htmlFor="wif-tr">
              Transfer Walk Adjust:{' '}
              <strong className="tabular">
                {transferAdj >= 0 ? `+${transferAdj}` : transferAdj} min
              </strong>
            </label>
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
            <label htmlFor="wif-age">
              Observation Age:{' '}
              <strong className="tabular">
                {obsAge} min {obsAge >= 12 ? '(Stale)' : ''}
              </strong>
            </label>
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
            <label htmlFor="wif-fog">Fog Severity Override</label>
            <select
              id="wif-fog"
              value={fogOverride}
              onChange={(e) => setFogOverride(e.target.value as FogSeverity | '')}
            >
              <option value="">Use Corridor Default</option>
              <option value="CLEAR">Clear</option>
              <option value="MODERATE_FOG">Moderate Fog</option>
              <option value="DENSE_FOG">Dense Fog</option>
              <option value="SEVERE_FOG">Severe Fog</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="wif-pf">Train 2 Platform Override</label>
            <input
              id="wif-pf"
              value={leg2Platform}
              onChange={(e) => setLeg2Platform(e.target.value)}
            />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label className="check-option">
              <input
                type="checkbox"
                checked={leg2Verified}
                onChange={(e) => setLeg2Verified(e.target.checked)}
              />
              Platform verified
            </label>
          </div>
        </div>

        {err && (
          <div className="notice-strip notice-error" role="alert" style={{ marginTop: 12 }}>
            <span>{err}</span>
          </div>
        )}

        <div className="action-row" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || isOffline}
            onClick={handleRun}
          >
            {running ? 'Running 2,000 Monte Carlo Trials...' : 'Recalculate Risk (What-If)'}
          </button>
          {simulated && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePinScenario}
            >
              Pin Scenario to Comparison
            </button>
          )}
        </div>
      </section>

      {(baseline || simulated) && (
        <section className="panel">
          <h3 className="subsection-title" style={{ marginBottom: 10 }}>
            Baseline vs Simulated Risk Comparison
          </h3>
          <WhatIfComparisonChart baseline={baseline} simulated={simulated} />
        </section>
      )}

      <div className="split-2">
        <section className="panel">
          <div className="header-row" style={{ alignItems: 'center' }}>
            <h2 className="section-title">Current Active Baseline</h2>
            {baseline && <StateBadge state={baseline.state} />}
          </div>
          {baseline ? (
            <div style={{ marginTop: 12 }}>
              <div className={`verdict-big-num verdict-num-${baseline.state}`}>
                {Math.round(baseline.p_miss * 100)}%
              </div>
              <p className="muted" style={{ margin: '6px 0' }}>
                {baseline.headline}
              </p>
              <div className="meta-line tabular">
                <span>
                  Transfer {baseline.transfer.min_minutes}–{baseline.transfer.max_minutes} min
                </span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>Margin p50: {baseline.margin_p50_minutes} min</span>
              </div>
            </div>
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>
              No baseline evaluation recorded yet.
            </p>
          )}
        </section>

        <section className="panel">
          <div className="header-row" style={{ alignItems: 'center' }}>
            <h2 className="section-title">What-If Outcome</h2>
            {simulated && <StateBadge state={simulated.state} />}
          </div>
          {simulated ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <div className={`verdict-big-num verdict-num-${simulated.state}`}>
                  {Math.round(simulated.p_miss * 100)}%
                </div>
                {deltaPct !== null && (
                  <span className="quiet-meta tabular" style={{ fontWeight: 700 }}>
                    {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs baseline
                  </span>
                )}
              </div>
              <p className="muted" style={{ margin: '6px 0' }}>
                {simulated.headline}
              </p>
              <div className="meta-line tabular">
                <span>
                  Transfer {simulated.transfer.min_minutes}–{simulated.transfer.max_minutes} min
                </span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>Margin p50: {simulated.margin_p50_minutes} min</span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>{simulated.data_label}</span>
              </div>
              <ul className="editorial-list" style={{ marginTop: 12 }}>
                {simulated.why_factors.slice(0, 4).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              {simExplanation && (
                <>
                  <hr className="panel-divider" />
                  <div style={{ fontSize: '0.88rem' }}>
                    <strong>Updated Recommendation:</strong> {simExplanation.next_action}
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>
              Adjust sliders above and click Recalculate Risk to compare outcomes.
            </p>
          )}
        </section>
      </div>

      {pinned.length > 0 && (
        <section className="panel">
          <div className="header-row" style={{ alignItems: 'center' }}>
            <h2 className="section-title">Pinned Scenarios ({pinned.length})</h2>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPinned([])}
            >
              Clear Scenarios
            </button>
          </div>
          <div className="board-table-wrap" style={{ marginTop: 12 }}>
            <table className="board-table">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Train 1 / Train 2 Delay</th>
                  <th>Transfer / Age</th>
                  <th>Fog / Platform</th>
                  <th>Signal</th>
                  <th>Miss Risk (Delta)</th>
                  <th>Margin p50</th>
                </tr>
              </thead>
              <tbody>
                {pinned.map((sc) => (
                  <tr key={sc.id}>
                    <td>
                      <strong>{sc.label}</strong>
                    </td>
                    <td className="mono">
                      +{sc.leg1Delay}m / +{sc.leg2Delay}m
                    </td>
                    <td className="mono">
                      {sc.transferAdj >= 0 ? `+${sc.transferAdj}` : sc.transferAdj}m / {sc.obsAge}m
                    </td>
                    <td>
                      {sc.fogOverride ? sc.fogOverride.replace('_', ' ') : 'Default'} · PF{' '}
                      {sc.platform}
                    </td>
                    <td>
                      <StateBadge state={sc.result.state} />
                    </td>
                    <td className="tabular">
                      <strong>{Math.round(sc.result.p_miss * 100)}%</strong>{' '}
                      {sc.deltaPct !== null && (
                        <span className="quiet-meta">
                          ({sc.deltaPct >= 0 ? `+${sc.deltaPct}%` : `${sc.deltaPct}%`})
                        </span>
                      )}
                    </td>
                    <td className="tabular">{sc.result.margin_p50_minutes} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
