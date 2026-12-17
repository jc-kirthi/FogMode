import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type {
  AlertStateSummary,
  EventBusEntry,
  HealthResponse,
  JourneyDetailResponse,
  NotificationEntry,
  RiskState,
} from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { UI_COPY, type Lang } from '../i18n/translations';

const READ_IDS_KEY = 'dhundh_read_notification_ids_v1';

function loadReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_IDS_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>): void {
  try {
    localStorage.setItem(READ_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore
  }
}

export function NotificationsView({
  lang,
  detail,
  isOffline,
}: {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
}) {
  const copy = UI_COPY[lang];
  const [notifications, setNotifications] = useState<NotificationEntry[]>(
    detail?.notifications || []
  );
  const [events, setEvents] = useState<EventBusEntry[]>([]);
  const [alertState, setAlertState] = useState<AlertStateSummary | null>(null);
  const [alarms, setAlarms] = useState<HealthResponse['telemetry'] | null>(null);
  const [stateFilter, setStateFilter] = useState<'ALL' | RiskState>('ALL');
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());
  const [demoNotice, setDemoNotice] = useState<string | null>(null);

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

  const filteredNotifications = notifications.filter((n) =>
    stateFilter === 'ALL' ? true : n.metadata?.state === stateFilter
  );
  const unreadCount = notifications.filter((n) => !readIds.has(n.notification_id)).length;

  function markRead(id: string) {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    saveReadIds(next);
  }

  function markAllRead() {
    const next = new Set(readIds);
    notifications.forEach((n) => next.add(n.notification_id));
    setReadIds(next);
    saveReadIds(next);
  }

  async function triggerLocalDemoAlert() {
    const latestNotif = notifications[0];
    const title = latestNotif?.subject || `Dhundh Local Demo: ${detail?.journey.title}`;
    const body =
      latestNotif?.message ||
      `Current state: ${detail?.latest_assessment?.state || 'UNKNOWN'} (${Math.round(
        (detail?.latest_assessment?.p_miss ?? 0) * 100
      )}% miss risk). Local browser demo only — not AWS SNS.`;
    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification(title, { body });
        setDemoNotice('Local browser notification triggered.');
        return;
      }
      if (Notification.permission !== 'denied') {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          new Notification(title, { body });
          setDemoNotice('Local browser notification triggered.');
          return;
        }
      }
    }
    setDemoNotice(`Local preview: ${title}`);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">{copy.notificationsTitle}</h2>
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

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
          {(['ALL', 'ACT', 'WATCH', 'UNKNOWN', 'CALM'] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={`btn btn-sm ${stateFilter === st ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStateFilter(st)}
            >
              {st}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={unreadCount === 0}
            onClick={markAllRead}
          >
            Mark All Read ({unreadCount} unread)
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void triggerLocalDemoAlert()}
          >
            Test Local Browser Notification
          </button>
        </div>
        {demoNotice && <p className="muted" style={{ marginTop: 8 }}>{demoNotice}</p>}

        {filteredNotifications.length === 0 ? (
          <p className="muted" style={{ marginTop: 14 }}>
            No notifications match this filter for the current journey.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
            {filteredNotifications.map((n) => {
              const isRead = readIds.has(n.notification_id);
              return (
                <div
                  key={n.notification_id}
                  className="kpi-box"
                  style={{ borderLeft: isRead ? undefined : '4px solid #0f172a' }}
                >
                  <div className="section-header">
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      {n.metadata?.state && <StateBadge state={n.metadata.state} />}
                      <strong>{n.subject}</strong>
                      {!isRead && <span className="pill pill-sim">Unread</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="pill pill-neutral">{n.delivery_mode}</span>
                      {n.metadata?.is_simulated && <span className="pill pill-sim">Simulated</span>}
                      {!isRead && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => markRead(n.notification_id)}
                        >
                          Mark Read
                        </button>
                      )}
                    </div>
                  </div>
                  <p style={{ margin: '8px 0 4px', whiteSpace: 'pre-line' }}>{n.message}</p>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    Channels: {n.channels.join(', ')} · Status: {n.status} · Time:{' '}
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>
              );
            })}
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
