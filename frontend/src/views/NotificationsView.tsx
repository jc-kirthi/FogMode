import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type {
  AlertStateSummary,
  EventBusEntry,
  HealthResponse,
  JourneyDetailResponse,
  NotificationEntry,
} from '../api/types';
import { StateBadge } from '../components/StateBadge';

export function NotificationsView({
  detail,
  isOffline,
}: {
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
}) {
  const [notifications, setNotifications] = useState<NotificationEntry[]>(
    detail?.notifications || []
  );
  const [events, setEvents] = useState<EventBusEntry[]>([]);
  const [alertState, setAlertState] = useState<AlertStateSummary | null>(null);
  const [alarms, setAlarms] = useState<HealthResponse['telemetry'] | null>(null);

  useEffect(() => {
    if (!detail) return;
    setNotifications(detail.notifications || []);
    if (isOffline) return;
    Promise.all([
      api.getNotifications(detail.journey.journey_id),
      api.getTelemetryAlarms(),
    ])
      .then(([res, alarmRes]) => {
        setNotifications(res.notifications);
        setEvents(res.event_bus_log);
        setAlertState(res.alert_state);
        setAlarms(alarmRes);
      })
      .catch(() => undefined);
  }, [detail, isOffline]);

  if (!detail) {
    return (
      <div className="card">
        <h2 className="section-title">Notifications &amp; SNS Audit</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey to inspect SNS notification dispatches, EventBridge `risk.changed` events, and conditional-write deduplication state.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">SNS Alert Log &amp; Deduplication Guard</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Language: <strong>{detail.journey.traveller.language === 'hi' ? 'Hindi (हिंदी)' : 'English'}</strong> ·
              Local alerts are recorded in <code>LOCAL_SNS_RUNTIME</code> (real AWS SNS is only active when deployed with AWS credentials).
            </p>
          </div>
          {alertState && (
            <span className="pill pill-neutral tabular">
              AlertState v{alertState.version} · Key: {alertState.last_dedup_key || 'none'}
            </span>
          )}
          {alarms && (
            <span className={`pill ${alarms.status === 'OK' ? 'pill-live' : 'pill-stale'}`}>
              CloudWatch Alarms: {alarms.status} ({alarms.alarms_in_alert} alerting)
            </span>
          )}
        </div>

        {notifications.length === 0 ? (
          <p className="muted" style={{ marginTop: 14 }}>
            No notifications dispatched for this journey yet.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
            {notifications.map((n) => (
              <div key={n.notification_id} className="kpi-box">
                <div className="section-header">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {n.metadata?.state && <StateBadge state={n.metadata.state} />}
                    <strong>{n.subject}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill pill-neutral">{n.delivery_mode}</span>
                    {n.metadata?.is_simulated && <span className="pill pill-sim">Simulated</span>}
                  </div>
                </div>
                <p style={{ margin: '8px 0 4px', whiteSpace: 'pre-line' }}>{n.message}</p>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  Channels: {n.channels.join(', ')} · Status: {n.status} · Time:{' '}
                  {new Date(n.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3 style={{ margin: 0 }}>EventBridge Bus Trace (`risk.changed`)</h3>
        {events.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            No EventBridge state-change events emitted yet.
          </p>
        ) : (
          <div style={{ overflowX: 'auto', marginTop: 10 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Transition</th>
                  <th>Miss Risk</th>
                  <th>Policy Decision</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const d = ev.detail as {
                    previous_state?: string | null;
                    state?: string;
                    p_miss?: number;
                    alert_decision?: { should_notify?: boolean; reason?: string };
                  };
                  return (
                    <tr key={ev.event_id}>
                      <td className="tabular">{new Date(ev.created_at).toLocaleTimeString()}</td>
                      <td>
                        {d.previous_state || 'INIT'} → <strong>{d.state}</strong>
                      </td>
                      <td className="tabular">
                        {d.p_miss !== undefined ? `${Math.round(d.p_miss * 100)}%` : '—'}
                      </td>
                      <td>
                        {d.alert_decision?.should_notify ? 'Notified' : 'Gated'}:{' '}
                        {d.alert_decision?.reason}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
