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
import { AsyncState } from '../components/AsyncState';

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
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!detail) return;
    setNotifications(detail.notifications || []);
    if (isOffline) return;
    setLoadError(null);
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
      .catch(() => setLoadError('Unable to load alerts and telemetry.'));
  }, [detail, isOffline]);

  const refreshNotifications = () => {
    if (!detail || isOffline) return;
    setLoadError(null);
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
      .catch(() => setLoadError('Unable to load alerts and telemetry.'));
  };

  if (!detail) {
    return (
      <section className="panel">
        <h2 className="section-title">{copy.notificationsTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey to inspect dispatched alerts, EventBridge transitions, and deduplication state.
        </p>
      </section>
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
    const title = latestNotif?.subject || `RailMist Local Preview: ${detail?.journey.title}`;
    const body =
      latestNotif?.message ||
      `Current signal: ${detail?.latest_assessment?.state || 'UNKNOWN'} (${Math.round(
        (detail?.latest_assessment?.p_miss ?? 0) * 100
      )}% miss risk). Local browser demo only — not live SMS/AWS SNS.`;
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <AsyncState error={loadError} onRetry={refreshNotifications} offline={isOffline} />
      <section className="panel">
        <div className="header-row">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
              {copy.notificationsTitle}
            </h1>
            <div className="meta-line" style={{ marginTop: 6 }}>
              <span>
                Language: <strong>{detail.journey.traveller.language === 'hi' ? 'Hindi (हिंदी)' : 'English'}</strong>
              </span>
              {alertState && (
                <>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span className="tabular">
                    Guard v{alertState.version} · Key: {alertState.last_dedup_key || 'none'}
                  </span>
                </>
              )}
              {alarms && (
                <>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span className={alarms.status === 'OK' ? 'meta-fresh-Live' : 'meta-fresh-Stale'}>
                    Alarms: {alarms.status} ({alarms.alarms_in_alert} alerting)
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="action-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={unreadCount === 0}
              onClick={markAllRead}
            >
              Mark All Read ({unreadCount})
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void triggerLocalDemoAlert()}
            >
              Preview Browser Alert
            </button>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div className="filter-bar" role="tablist" aria-label="Filter alerts by signal">
            {(['ALL', 'ACT', 'WATCH', 'UNKNOWN', 'CALM'] as const).map((st) => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={stateFilter === st}
                className={`filter-tab ${stateFilter === st ? 'active' : ''}`}
                onClick={() => setStateFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {demoNotice && (
          <p className="muted" style={{ marginTop: 10 }}>
            {demoNotice}
          </p>
        )}

        {filteredNotifications.length === 0 ? (
          <p className="muted" style={{ marginTop: 16 }}>
            No notifications match this filter for the current journey.
          </p>
        ) : (
          <div className="inbox-list" style={{ marginTop: 16 }}>
            {filteredNotifications.map((n) => {
              const isRead = readIds.has(n.notification_id);
              return (
                <div
                  key={n.notification_id}
                  className={`inbox-row ${isRead ? '' : 'unread'}`}
                >
                  <div className="header-row" style={{ alignItems: 'center' }}>
                    <div className="action-row" style={{ gap: 8 }}>
                      {n.metadata?.state && <StateBadge state={n.metadata.state} />}
                      <strong style={{ fontSize: '0.96rem' }}>{n.subject}</strong>
                      {!isRead && (
                        <span className="meta-tag-sim" style={{ fontSize: '0.78rem' }}>
                          Unread
                        </span>
                      )}
                    </div>
                    <div className="action-row" style={{ gap: 8 }}>
                      <span className="quiet-meta">{n.delivery_mode}</span>
                      {n.metadata?.is_simulated && (
                        <span className="meta-tag-sim" style={{ fontSize: '0.78rem' }}>
                          Simulated
                        </span>
                      )}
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
                  <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{n.message}</p>
                  <div className="meta-line">
                    <span>Channels: {n.channels.join(', ')}</span>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span>Status: {n.status}</span>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span className="tabular">{new Date(n.created_at).toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="section-title">Dispatch &amp; Deduplication Trace (`risk.changed`)</h2>
        {events.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            No state-change events emitted yet for this journey.
          </p>
        ) : (
          <div className="board-table-wrap" style={{ marginTop: 12 }}>
            <table className="board-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Signal Transition</th>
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
                      <td className="mono">{new Date(ev.created_at).toLocaleTimeString()}</td>
                      <td>
                        {d.previous_state || 'INIT'} → <strong>{d.state}</strong>
                      </td>
                      <td className="tabular">
                        {d.p_miss !== undefined ? `${Math.round(d.p_miss * 100)}%` : '—'}
                      </td>
                      <td className="muted">
                        <strong>
                          {d.alert_decision?.should_notify ? 'Notified' : 'Suppressed'}:
                        </strong>{' '}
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
