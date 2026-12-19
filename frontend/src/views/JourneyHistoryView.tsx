import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { FullReplayResult, HistoryEntry } from '../api/types';

export function JourneyHistoryView({
  fullBenchmark,
  isOffline,
}: {
  fullBenchmark: FullReplayResult | null;
  isOffline: boolean;
}) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOffline) return;
    setLoading(true);
    api
      .getHistory()
      .then((res) => setHistory(res.history))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [isOffline]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Completed Journey History</h2>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
