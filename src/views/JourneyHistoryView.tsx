import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { FullReplayResult, HistoryDetailResponse, HistoryEntry } from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { RiskTrendChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';
import { AsyncState } from '../components/AsyncState';

export function JourneyHistoryView({
  lang,
  fullBenchmark,
  isOffline,
}: {
  lang: Lang;
  fullBenchmark: FullReplayResult | null;
  isOffline: boolean;
}) {
  const copy = UI_COPY[lang];
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [inspected, setInspected] = useState<HistoryDetailResponse | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectErr, setInspectErr] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    if (isOffline) return;
    setLoading(true);
    setLoadErr(null);
    api
      .getHistory()
      .then((res) => setHistory(res.history))
      .catch(() => setLoadErr('Unable to load journey history.'))
      .finally(() => setLoading(false));
  }, [isOffline]);

  const refreshHistory = () => {
    if (isOffline) return;
    setLoading(true);
    setLoadErr(null);
    api
      .getHistory()
      .then((res) => setHistory(res.history))
      .catch(() => setLoadErr('Unable to load journey history.'))
      .finally(() => setLoading(false));
  };

  async function handleInspect(journeyId: string) {
    setInspectLoading(true);
    setInspectErr(null);
    try {
      const res = await api.getHistoryDetail(journeyId);
      setInspected(res);
    } catch (e) {
      setInspectErr(e instanceof Error ? e.message : 'Unable to load journey detail');
    } finally {
      setInspectLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <AsyncState loading={loading} loadingText="Loading journey history…" error={loadErr} onRetry={refreshHistory} offline={isOffline} />
      <section className="panel">
        <div className="header-row">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
              {copy.historyTitle}
            </h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Closed journeys, final connection states, and recorded outcomes.
            </p>
          </div>
          {loading && <span className="quiet-meta">Loading ledger...</span>}
        </div>

        {history.length === 0 ? (
          <p className="muted" style={{ marginTop: 14 }}>
            No completed journeys logged yet. Close an active journey in My Journey to archive its outcome.
          </p>
        ) : (
          <div className="board-table-wrap" style={{ marginTop: 14 }}>
            <table className="board-table">
              <thead>
                <tr>
                  <th>Journey</th>
                  <th>Route</th>
                  <th>Final Signal</th>
                  <th>Alerts</th>
                  <th>Outcome</th>
                  <th>Mode</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.history_id}>
                    <td>
                      <strong>{h.title}</strong>
                      <div className="mono quiet-meta">
                        {h.leg1_train} + {h.leg2_train}
                      </div>
                    </td>
                    <td>{h.route}</td>
                    <td className="tabular">
                      <strong>{h.final_state}</strong>
                      {h.final_p_miss !== null ? ` (${Math.round(h.final_p_miss * 100)}%)` : ''}
                    </td>
                    <td className="tabular">{h.notifications_sent}</td>
                    <td>
                      {h.outcome}
                      {h.took_backup_train ? ` · Backup ${h.took_backup_train}` : ''}
                    </td>
                    <td>
                      <span className={h.is_simulated ? 'meta-tag-sim' : 'quiet-meta'}>
                        {h.is_simulated ? 'Simulated' : 'User Journey'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isOffline || inspectLoading}
                        onClick={() => void handleInspect(h.journey_id)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {inspectErr && (
          <div className="notice-strip notice-error" role="alert" style={{ marginTop: 10 }}>
            <span>{inspectErr}</span>
          </div>
        )}
      </section>

      {inspected && (
        <section className="panel">
          <div className="header-row">
            <div>
              <h2 className="section-title">Journey Inspection · {inspected.journey.title}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                <span className="mono">{inspected.journey.leg1.train_number}</span> (
                {inspected.journey.leg1.origin_station} → {inspected.journey.junction_station}) +{' '}
                <span className="mono">{inspected.journey.leg2.train_number}</span> (
                {inspected.journey.junction_station} →{' '}
                {inspected.journey.leg2.destination_station})
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setInspected(null)}
            >
              Close Inspection
            </button>
          </div>

          <div className="split-2" style={{ marginTop: 16 }}>
            <div>
              <h3 className="subsection-title" style={{ marginBottom: 8 }}>
                Risk Timeline ({inspected.assessments.length} evaluations)
              </h3>
              <RiskTrendChart assessments={inspected.assessments} />
              {inspected.assessments.length > 0 && (
                <ul className="editorial-list" style={{ marginTop: 10, fontSize: '0.85rem' }}>
                  {inspected.assessments.map((a, idx) => (
                    <li key={idx}>
                      <StateBadge state={a.state} /> ·{' '}
                      <strong className="tabular">{Math.round(a.p_miss * 100)}%</strong> ·{' '}
                      <span className="mono">
                        {new Date(a.evaluated_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>{' '}
                      — {a.headline}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="subsection-title" style={{ marginBottom: 8 }}>
                Dispatched Alerts ({inspected.notifications.length})
              </h3>
              {inspected.notifications.length === 0 ? (
                <p className="muted">No notifications were dispatched for this journey.</p>
              ) : (
                <div className="inbox-list">
                  {inspected.notifications.map((n) => (
                    <div key={n.notification_id} className="inbox-row">
                      <strong style={{ fontSize: '0.88rem' }}>{n.subject}</strong>
                      <div className="muted" style={{ whiteSpace: 'pre-line' }}>
                        {n.message}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {fullBenchmark && (
        <section className="panel">
          <div className="header-row" style={{ alignItems: 'center' }}>
            <h2 className="section-title">
              Latest Simulation Benchmark ({fullBenchmark.title})
            </h2>
            <span className="meta-tag-sim">Simulation Benchmark</span>
          </div>
          <div className="stat-strip" style={{ marginTop: 12 }}>
            <div className="stat-cell">
              <div className="stat-label">RailMist Alerts Sent</div>
              <div className="stat-value tabular">
                {fullBenchmark.benchmark_comparison.dhundh_notifications_sent}
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">First Warning Lead Time</div>
              <div className="stat-value tabular">
                {fullBenchmark.benchmark_comparison.dhundh_first_warning_lead_minutes} min
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Naive (&gt;15m) Alerts</div>
              <div className="stat-value tabular">
                {fullBenchmark.benchmark_comparison.naive_alerts_triggered}
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Naive Stale Blind Spots</div>
              <div className="stat-value tabular">
                {fullBenchmark.benchmark_comparison.naive_stale_blind_spots}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
