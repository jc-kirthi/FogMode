import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { FogIntelligenceResponse, JourneyDetailResponse } from '../api/types';
import { FreshnessPill } from '../components/FreshnessPill';
import { StateBadge } from '../components/StateBadge';
import { UncertaintyCurveChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';
import { AsyncState } from '../components/AsyncState';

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
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pfLeg, setPfLeg] = useState<'leg1' | 'leg2'>('leg2');
  const [newPf, setNewPf] = useState('9');
  const [pfVerified, setPfVerified] = useState(true);
  const [pfBusy, setPfBusy] = useState(false);
  const [pfStatus, setPfStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!detail || isOffline) return;
    setLoading(true);
    setLoadError(null);
    api
      .getFogIntelligence(detail.journey.journey_id)
      .then((res) => setFogData(res))
      .catch(() => setLoadError('Unable to load fog intelligence.'))
      .finally(() => setLoading(false));
  }, [detail, isOffline]);

  const refreshFog = () => {
    if (!detail || isOffline) return;
    setLoading(true);
    setLoadError(null);
    api
      .getFogIntelligence(detail.journey.journey_id)
      .then((res) => setFogData(res))
      .catch(() => setLoadError('Unable to load fog intelligence.'))
      .finally(() => setLoading(false));
  };

  if (!detail) {
    return (
      <section className="panel">
        <h2 className="section-title">{copy.fogIntelTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or start a fog-night simulation to inspect upstream corridor delays and observation freshness.
        </p>
      </section>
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
        `Platform updated (${pfLeg.toUpperCase()} → PF ${newPf.trim()}): connection signal is now ${res.assessment.state} (${Math.round(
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <AsyncState
        loading={loading}
        loadingText="Loading fog intelligence…"
        error={loadError}
        onRetry={refreshFog}
        offline={isOffline}
      />
      <section className="panel">
        <div className="header-row">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
              {copy.fogIntelTitle}
            </h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Monitors upstream trains along the corridor and expands arrival uncertainty when train feeds go stale.
            </p>
          </div>
          <div className="meta-line">
            {fog?.is_simulated && <span className="meta-tag-sim">Simulation · Heuristic Prior</span>}
            {loading && <span className="quiet-meta">Updating...</span>}
          </div>
        </div>

        {fog && (
          <div className="stat-strip" style={{ marginTop: 14 }}>
            <div className="stat-cell">
              <div className="stat-label">Corridor Fog Severity</div>
              <div className="stat-value">{fog.severity.replace('_', ' ')}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Mean Corridor Delay</div>
              <div className="stat-value tabular">+{fog.mean_corridor_delay_minutes} min</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Delay Drift Rate</div>
              <div className="stat-value tabular">+{fog.drift_per_minute} min/min</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Uncertainty Multiplier</div>
              <div className="stat-value tabular">{fog.uncertainty_multiplier}×</div>
            </div>
          </div>
        )}

        <div style={{ marginTop: 14 }}>
          <FreshnessPill freshness={freshness} />
          {fog && (
            <p style={{ margin: '8px 0 0', fontWeight: 500 }}>
              {fog.summary}
            </p>
          )}
        </div>
      </section>

      <div className="split-2">
        <section className="panel">
          <h2 className="section-title">Uncertainty Growth as Feed Ages</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            Evaluated across observation ages 2m → 28m using the 2,000-sample Monte Carlo engine.
          </p>
          {fogData?.age_uncertainty_curve ? (
            <>
              <UncertaintyCurveChart curve={fogData.age_uncertainty_curve} />
              <div className="replay-strip" style={{ marginTop: 10 }}>
                {fogData.age_uncertainty_curve.map((pt) => (
                  <div key={pt.age_minutes} className="replay-step-cell">
                    <div className="mono" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                      {pt.age_minutes}m ({pt.freshness})
                    </div>
                    <StateBadge state={pt.state} />
                    <div className="quiet-meta tabular">
                      ±{pt.uncertainty_spread_minutes}m · {Math.round(pt.p_miss * 100)}%
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>
              Connect online to compute age-uncertainty sensitivity curve.
            </p>
          )}
        </section>

        <section className="panel">
          <h2 className="section-title">Platform Change Assistant</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            Apply a station platform change to recalculate transfer walk time, risk, and alert delivery.
          </p>
          <form onSubmit={handlePlatformSubmit} style={{ marginTop: 12 }}>
            <div className="field-grid">
              <div className="field">
                <label htmlFor="pf-leg">Train Leg</label>
                <select
                  id="pf-leg"
                  value={pfLeg}
                  onChange={(e) => setPfLeg(e.target.value as 'leg1' | 'leg2')}
                >
                  <option value="leg1">First Train (Inbound)</option>
                  <option value="leg2">Connecting Train (Outbound)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pf-val">New Platform Number</label>
                <input
                  id="pf-val"
                  value={newPf}
                  onChange={(e) => setNewPf(e.target.value)}
                  required
                />
              </div>
            </div>
            <label className="check-option" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={pfVerified}
                onChange={(e) => setPfVerified(e.target.checked)}
              />
              Verified station platform announcement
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

          <hr className="panel-divider" />

          <h3 className="subsection-title" style={{ marginBottom: 10 }}>
            Upstream Corridor Trains
          </h3>
          {fogData?.corridor_trains?.length ? (
            <div className="board-table-wrap">
              <table className="board-table">
                <thead>
                  <tr>
                    <th>Train</th>
                    <th>Delay</th>
                    <th>Distance Ahead</th>
                    <th>Feed Source</th>
                  </tr>
                </thead>
                <tbody>
                  {fogData.corridor_trains.map((t) => (
                    <tr key={t.train_number}>
                      <td>
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {t.train_number}
                        </span>{' '}
                        · {t.train_name}
                      </td>
                      <td className="tabular">+{t.delay_minutes} min</td>
                      <td className="tabular">{t.distance_ahead_km} km</td>
                      <td>
                        <span
                          className={
                            t.source === 'LIVE_FEED'
                              ? 'meta-fresh-Live'
                              : t.source === 'SIMULATION_REPLAY'
                              ? 'meta-tag-sim'
                              : 'meta-fresh-Estimated'
                          }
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
            </div>
          ) : (
            <p className="muted">No upstream corridor observations recorded yet for this route.</p>
          )}
        </section>
      </div>
    </div>
  );
}
