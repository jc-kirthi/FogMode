import type { ReactNode } from 'react';
import type { HealthResponse, JourneySummaryItem } from '../api/types';
import { NAV_LABELS, UI_COPY, type Lang, type NavSection } from '../i18n/translations';
import { formatCacheAge } from '../lib/offlineCache';

interface AppShellProps {
  lang: Lang;
  onToggleLang: (lang: Lang) => void;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  journeys: JourneySummaryItem[];
  selectedJourneyId: string | null;
  onSelectJourney: (journeyId: string) => void;
  health: HealthResponse | null;
  isOffline: boolean;
  cachedAt: string | null;
  errorMsg: string | null;
  onDismissError: () => void;
  children: ReactNode;
}

const SECTIONS: NavSection[] = [
  'dashboard',
  'my-journey',
  'connection-risk',
  'alternatives',
  'what-if',
  'fog-intelligence',
  'notifications',
  'history',
  'profile',
];

export function AppShell({
  lang,
  onToggleLang,
  activeSection,
  onSelectSection,
  journeys,
  selectedJourneyId,
  onSelectJourney,
  health,
  isOffline,
  cachedAt,
  errorMsg,
  onDismissError,
  children,
}: AppShellProps) {
  const labels = NAV_LABELS[lang];
  const copy = UI_COPY[lang];

  return (
    <div className="app-layout">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand-box">
          <div className="brand-title">{copy.appTitle}</div>
          <div className="brand-sub">{copy.tagline}</div>
        </div>

        <nav className="nav-list">
          {SECTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              className={`nav-btn ${activeSection === sec ? 'active' : ''}`}
              onClick={() => onSelectSection(sec)}
            >
              <span>{labels[sec]}</span>
            </button>
          ))}
        </nav>

        <div style={{ marginTop: 'auto', padding: '10px', fontSize: '0.75rem', color: '#94a3b8' }}>
          <div>
            Runtime: <strong style={{ color: '#e2e8f0' }}>{health?.runtime_mode || 'local'}</strong>
          </div>
          <div>
            AWS Live: <strong style={{ color: '#e2e8f0' }}>{health?.aws_live ? 'Yes' : 'No (Local)'}</strong>
          </div>
          <div>
            Schedules: <strong style={{ color: '#e2e8f0' }}>{health?.telemetry.active_schedules ?? 0}</strong>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <label htmlFor="journey-selector" className="muted" style={{ fontWeight: 600 }}>
              {copy.activeJourneyLabel}
            </label>
            <select
              id="journey-selector"
              value={selectedJourneyId || ''}
              onChange={(e) => onSelectJourney(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-strong)',
                fontWeight: 600,
                background: '#fff',
              }}
            >
              {journeys.length === 0 && <option value="">No journeys yet</option>}
              {journeys.map((item) => (
                <option key={item.journey.journey_id} value={item.journey.journey_id}>
                  {item.journey.title} ({item.journey.leg1.origin_station} →{' '}
                  {item.journey.junction_station} → {item.journey.leg2.destination_station})
                </option>
              ))}
            </select>
          </div>

          <div className="topbar-right">
            <span className="pill pill-neutral">
              {health?.aws_live ? 'AWS Live' : 'Local Runtime (AWS Off)'}
            </span>
            <div role="group" aria-label="Language toggle" style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`btn btn-sm ${lang === 'en' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => onToggleLang('en')}
              >
                English
              </button>
              <button
                type="button"
                className={`btn btn-sm ${lang === 'hi' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => onToggleLang('hi')}
              >
                हिंदी
              </button>
            </div>
          </div>
        </header>

        <main className="page-content">
          {isOffline && (
            <div className="banner banner-offline" role="alert">
              <span>
                {copy.offlineBanner}
                {cachedAt ? ` · ${formatCacheAge(cachedAt)}` : ''}
              </span>
            </div>
          )}

          {!health?.aws_live && !isOffline && (
            <div className="banner banner-info">
              <span>{copy.localModeBanner}</span>
              <span className="muted">
                Telemetry: {health?.telemetry.status || 'Checking...'} · Active schedules:{' '}
                {health?.telemetry.active_schedules ?? 0}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="banner banner-error" role="alert">
              <span>{errorMsg}</span>
              <button type="button" className="btn btn-sm btn-secondary" onClick={onDismissError}>
                Dismiss
              </button>
            </div>
          )}

          {children}
        </main>

        <nav className="mobile-nav" aria-label="Mobile navigation">
          {SECTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              className={`nav-btn ${activeSection === sec ? 'active' : ''}`}
              onClick={() => onSelectSection(sec)}
            >
              {labels[sec]}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
