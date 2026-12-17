import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { FogIntelligenceResponse, JourneyDetailResponse } from '../api/types';
import { FreshnessPill } from '../components/FreshnessPill';
import { StateBadge } from '../components/StateBadge';
import { UncertaintyCurveChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';

interface FogIntelligenceViewProps {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
  onPlatformUpdated: () => Promise<void>;
}

export function FogIntelligenceView({
  lang,
  detail,
  isOffline,
  onPlatformUpdated,
}: FogIntelligenceViewProps) {
  const copy = UI_COPY[lang];
  const [fogData, setFogData] = useState<FogIntelligenceResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const [pfLeg, setPfLeg] = useState<'leg1' | 'leg2'>('leg2');
  const [newPf, setNewPf] = useState('9');
  const [pfVerified, setPfVerified] = useState(true);
  const [pfBusy, setPfBusy] = useState(false);
  const [pfStatus, setPfStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!detail || isOffline) return;
    setLoading(true);
    api
      .getFogIntelligence(detail.journey.journey_id)
      .then((res) => setFogData(res))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [detail, isOffline]);

  if (!detail) {
    return (
      <div className="card">
        <h2 className="section-title">Fog Intelligence &amp; Platform Assistant</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or run a fog-night replay to inspect corridor delay trends and age-uncertainty curves.
        </p>
      </div>
    );
  }

  const fog = fogData?.fog || detail.latest_assessment?.fog || null;
  const freshness = fogData?.leg1_freshness || detail.latest_assessment?.leg1_freshness || null;

  async function handlePlatformSubmit(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setPfBusy(true);
    setPfStatus(null);
    try {
      const res = await api.platformChange(detail.journey.journey_id, {
        leg: pfLeg,
        platform: newPf.trim(),
        verified: pfVerified,
        evaluated_at: detail.latest_assessment?.evaluated_at,
      });
      setPfStatus(
        `Platform updated (${pfLeg.toUpperCase()} → PF ${newPf.trim()}): risk is now ${res.assessment.state} (${Math.round(
          res.assessment.p_miss * 100
        )}%).`
      );
      await onPlatformUpdated();
      const refreshed = await api.getFogIntelligence(detail.journey.journey_id);
      setFogData(refreshed);
    } catch (err) {
      setPfStatus(err instanceof Error ? err.message : 'Platform update failed');
    } finally {
      setPfBusy(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">{copy.fogIntelTitle}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Analyses upstream trains on the same corridor and increases uncertainty as feed updates go stale.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {fog?.is_simulated && <span className="pill pill-sim">Simulation · Heuristic Prior</span>}
            {loading && <span className="pill pill-neutral">Updating...</span>}
          </div>
        </div>

        {fog && (
          <div className="grid-4" style={{ marginTop: 14 }}>
            <div className="kpi-box">
              <div className="kpi-label">Fog Severity</div>
              <div className="kpi-value">{fog.severity.replace('_', ' ')}</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Mean Corridor Delay</div>
              <div className="kpi-value tabular">+{fog.mean_corridor_delay_minutes} min</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Drift Rate</div>
              <div className="kpi-value tabular">+{fog.drift_per_minute} min/min</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Uncertainty Multiplier</div>
              <div className="kpi-value tabular">{fog.uncertainty_multiplier}×</div>
            </div>
          </div>
        )}

        <div style={{ marginTop: 12 }}>
          <FreshnessPill freshness={freshness} />
          {fog && <p style={{ marginTop: 8, marginBottom: 0 }}>{fog.summary}</p>}
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h3 style={{ margin: 0 }}>Uncertainty Growth as Feed Ages</h3>
          <p className="muted" style={{ marginTop: 4 }}>
            Computed via the 2,000-sample Monte Carlo engine across observation ages 2m → 28m.
          </p>
          {fogData?.age_uncertainty_curve ? (
            <>
              <UncertaintyCurveChart curve={fogData.age_uncertainty_curve} />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {fogData.age_uncertainty_curve.map((pt) => (
                  <div key={pt.age_minutes} className="kpi-box" style={{ padding: '6px 9px' }}>
                    <div className="tabular" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                      {pt.age_minutes}m ({pt.freshness})
                    </div>
                    <StateBadge state={pt.state} />
                    <div className="muted tabular" style={{ fontSize: '0.75rem', marginTop: 3 }}>
                      ±{pt.uncertainty_spread_minutes}m · {Math.round(pt.p_miss * 100)}%
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="muted">Connect online to compute live age-sensitivity curve.</p>
          )}
        </section>

        <section className="card">
          <h3 style={{ margin: 0 }}>Platform Change Assistant</h3>
          <p className="muted" style={{ marginTop: 4 }}>
            Detect or enter a platform change to recalculate transfer duration, risk, and alert delivery.
          </p>
          <form onSubmit={handlePlatformSubmit} style={{ marginTop: 12 }}>
            <div className="field-grid">
              <div className="field">
                <label htmlFor="pf-leg">Leg</label>
                <select
                  id="pf-leg"
                  value={pfLeg}
                  onChange={(e) => setPfLeg(e.target.value as 'leg1' | 'leg2')}
                >
                  <option value="leg1">Leg 1 (Inbound)</option>
                  <option value="leg2">Leg 2 (Connecting)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pf-val">New Platform</label>
                <input
                  id="pf-val"
                  value={newPf}
                  onChange={(e) => setNewPf(e.target.value)}
                  required
                />
              </div>
            </div>
            <label style={{ display: 'flex', gap: 8, marginTop: 10, fontSize: '0.86rem' }}>
              <input
                type="checkbox"
                checked={pfVerified}
                onChange={(e) => setPfVerified(e.target.checked)}
              />
              Verified station platform update
            </label>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              style={{ marginTop: 12 }}
              disabled={pfBusy || isOffline}
            >
              Apply Platform Change &amp; Recalculate
            </button>
            {pfStatus && (
              <p style={{ marginTop: 10, fontWeight: 600, fontSize: '0.88rem' }}>{pfStatus}</p>
            )}
          </form>

          <h4 style={{ marginTop: 18, marginBottom: 8 }}>Upstream Corridor Trains</h4>
          {fogData?.corridor_trains?.length ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Train</th>
                  <th>Delay</th>
                  <th>Ahead</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {fogData.corridor_trains.map((t) => (
                  <tr key={t.train_number}>
                    <td>
                      {t.train_number} · {t.train_name}
                    </td>
                    <td className="tabular">+{t.delay_minutes} min</td>
                    <td className="tabular">{t.distance_ahead_km} km</td>
                    <td>
                      <span
                        className={`pill ${
                          t.source === 'LIVE_FEED'
                            ? 'pill-live'
                            : t.source === 'SIMULATION_REPLAY'
                            ? 'pill-sim'
                            : 'pill-estimated'
                        }`}
                      >
                        {t.source === 'LIVE_FEED'
                          ? 'Live'
                          : t.source === 'SIMULATION_REPLAY'
                          ? 'Simulated'
                          : 'Estimated'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No upstream corridor observations recorded yet for this corridor.</p>
          )}
        </section>
      </div>
    </div>
  );
}
