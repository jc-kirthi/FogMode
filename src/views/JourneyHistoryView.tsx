import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { FullReplayResult, HistoryDetailResponse, HistoryEntry } from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { RiskTrendChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';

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

  useEffect(() => {
    if (isOffline) return;
    setLoading(true);
    api
      .getHistory()
      .then((res) => setHistory(res.history))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [isOffline]);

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">{copy.historyTitle}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Closed journeys, final connection risk states, and recorded outcomes.
            </p>
          </div>
          {loading && <span className="pill pill-neutral">Loading...</span>}
        </div>

        {history.length === 0 ? (
          <p className="muted" style={{ marginTop: 14 }}>
            No completed journeys logged yet. Disarm an active journey in My Journey to archive its outcome.
          </p>
        ) : (
          <div style={{ overflowX: 'auto', marginTop: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Journey</th>
                  <th>Route</th>
                  <th>Final State</th>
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
                      <div className="muted" style={{ fontSize: '0.76rem' }}>
                        {h.leg1_train} + {h.leg2_train}
                      </div>
                    </td>
                    <td>{h.route}</td>
                    <td>
                      {h.final_state}
                      {h.final_p_miss !== null ? ` (${Math.round(h.final_p_miss * 100)}%)` : ''}
                    </td>
                    <td className="tabular">{h.notifications_sent}</td>
                    <td>
                      {h.outcome}
                      {h.took_backup_train ? ` · Backup ${h.took_backup_train}` : ''}
                    </td>
                    <td>
                      {h.is_simulated ? (
                        <span className="pill pill-sim">Simulated</span>
                      ) : (
                        <span className="pill pill-neutral">User Journey</span>
                      )}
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
        {inspectErr && <p style={{ color: '#b91c1c', marginTop: 10 }}>{inspectErr}</p>}
      </section>

      {inspected && (
        <section className="card">
          <div className="section-header">
            <div>
              <h3 style={{ margin: 0 }}>Journey Inspection: {inspected.journey.title}</h3>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                {inspected.journey.leg1.train_number} ({inspected.journey.leg1.origin_station} -&gt;{' '}
                {inspected.journey.junction_station}) + {inspected.journey.leg2.train_number} ({' '}
                {inspected.journey.junction_station} -&gt; {inspected.journey.leg2.destination_station})
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setInspected(null)}
            >
              Close
            </button>
          </div>

          <div className="grid-2" style={{ marginTop: 14 }}>
            <div className="kpi-box">
              <strong>Risk Assessment Timeline ({inspected.assessments.length})</strong>
              <RiskTrendChart assessments={inspected.assessments} />
              {inspected.assessments.length > 0 && (
                <ul className="why-list" style={{ marginTop: 8, fontSize: '0.84rem' }}>
                  {inspected.assessments.map((a, idx) => (
                    <li key={idx}>
                      <StateBadge state={a.state} /> · {Math.round(a.p_miss * 100)}% miss risk ·{' '}
                      {new Date(a.evaluated_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      ({a.headline})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="kpi-box">
              <strong>Dispatched Notifications ({inspected.notifications.length})</strong>
              {inspected.notifications.length === 0 ? (
                <p className="muted" style={{ marginTop: 8 }}>
                  No notifications were dispatched for this journey.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                  {inspected.notifications.map((n) => (
                    <div key={n.notification_id} style={{ borderBottom: '1px solid var(--border-fog)', paddingBottom: 6 }}>
                      <strong style={{ fontSize: '0.86rem' }}>{n.subject}</strong>
                      <div className="muted" style={{ fontSize: '0.78rem', whiteSpace: 'pre-line' }}>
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
        <section className="card">
          <div className="section-header">
            <h3 style={{ margin: 0 }}>Latest Fog-Night Replay Benchmark ({fullBenchmark.title})</h3>
            <span className="pill pill-sim">Simulation Benchmark</span>
          </div>
          <div className="grid-4" style={{ marginTop: 12 }}>
            <div className="kpi-box">
              <div className="kpi-label">Dhundh Alerts Sent</div>
              <div className="kpi-value tabular">
                {fullBenchmark.benchmark_comparison.dhundh_notifications_sent}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Warning Lead Time</div>
              <div className="kpi-value tabular">
                {fullBenchmark.benchmark_comparison.dhundh_first_warning_lead_minutes} min
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Naive Rule (&gt;15m) Alerts</div>
              <div className="kpi-value tabular">
                {fullBenchmark.benchmark_comparison.naive_alerts_triggered}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Naive Stale Blind Spots</div>
              <div className="kpi-value tabular">
                {fullBenchmark.benchmark_comparison.naive_stale_blind_spots}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
