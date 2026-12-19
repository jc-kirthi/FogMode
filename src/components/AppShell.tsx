import { useState, type ReactNode } from 'react';
import type { HealthResponse, JourneySummaryItem } from '../api/types';
import { NAV_LABELS, UI_COPY, type Lang, type NavSection } from '../i18n/translations';
import { formatCacheAge } from '../lib/offlineCache';
import type {
  AtmosphereTheme,
  AtmosphereThemeSetting,
  FogIntensity,
} from '../lib/atmosphere';
import {
  IconBell,
  IconDashboard,
  IconFog,
  IconHome,
  IconHistory,
  IconJourney,
  IconMore,
  IconProfile,
  IconRisk,
  IconSimulator,
  IconTrains,
} from './Icons';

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
  initialLoading: boolean;
  initialLoadFailed: boolean;
  onRetryInitialLoad: () => void;
  theme: AtmosphereTheme;
  themeSetting: AtmosphereThemeSetting;
  fogIntensity: FogIntensity;
  onThemeSettingChange: (setting: AtmosphereThemeSetting) => void;
  onFogIntensityChange: (intensity: FogIntensity) => void;
  children: ReactNode;
}

const SECTION_ICON: Record<NavSection, () => ReactNode> = {
  home: IconHome,
  dashboard: IconDashboard,
  'my-journey': IconJourney,
  'connection-risk': IconRisk,
  alternatives: IconTrains,
  'what-if': IconSimulator,
  'fog-intelligence': IconFog,
  notifications: IconBell,
  history: IconHistory,
  profile: IconProfile,
};

const PRIMARY_MOBILE_SECTIONS: NavSection[] = [
  'home',
  'dashboard',
  'my-journey',
  'connection-risk',
];

const SECONDARY_MOBILE_SECTIONS: NavSection[] = [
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
  initialLoading,
  initialLoadFailed,
  onRetryInitialLoad,
  theme,
  themeSetting,
  fogIntensity,
  onThemeSettingChange,
  onFogIntensityChange,
  children,
}: AppShellProps) {
  const labels = NAV_LABELS[lang];
  const copy = UI_COPY[lang];
  const [moreOpen, setMoreOpen] = useState(false);
  const themeLabels: Record<AtmosphereTheme, string> = {
    morning: copy.atmosphereMorning,
    afternoon: copy.atmosphereAfternoon,
    evening: copy.atmosphereEvening,
    night: copy.atmosphereNight,
  };

  const navGroups: Array<{ label: string; items: NavSection[] }> = [
    {
      label: copy.navGroupTrip,
      items: ['home', 'dashboard', 'my-journey', 'connection-risk', 'alternatives'],
    },
    {
      label: copy.navGroupTools,
      items: ['what-if', 'fog-intelligence'],
    },
    {
      label: copy.navGroupRecords,
      items: ['notifications', 'history', 'profile'],
    },
  ];

  const isSecondaryActive = SECONDARY_MOBILE_SECTIONS.includes(activeSection);

  function selectAndCloseMore(sec: NavSection) {
    onSelectSection(sec);
    setMoreOpen(false);
  }

  return (
    <div className={`shell-layout ${activeSection === 'home' ? 'home-mode' : ''}`}>
      <aside className="rail-nav" aria-label="Primary navigation">
        <div className="rail-brand">
          <div className="rail-wordmark">
            <span className="brand-mark" aria-hidden="true">R</span>
            <span>{copy.appTitle}</span>
          </div>
          <div className="rail-subtitle">{copy.tagline}</div>
        </div>

        <nav className="rail-groups">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="rail-group-label">{group.label}</div>
              <div className="rail-list">
                {group.items.map((sec) => {
                  const Icon = SECTION_ICON[sec];
                  return (
                    <button
                      key={sec}
                      type="button"
                      className={`rail-item ${activeSection === sec ? 'active' : ''}`}
                      onClick={() => onSelectSection(sec)}
                    >
                      <Icon />
                      <span>{labels[sec]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="rail-footer">
          <div>
            Runtime: <strong>{health?.runtime_mode || 'local'}</strong>
          </div>
          <div>
            Feed: <strong>{health?.aws_live ? 'AWS Live' : 'Local Emulator'}</strong>
          </div>
          <div>
            Active monitors: <strong>{health?.telemetry.active_schedules ?? 0}</strong>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="utility-topbar">
          <span className="mobile-brand-inline">RailMist</span>

          <div className="journey-picker-wrap">
            <label htmlFor="journey-selector" className="journey-picker-label">
              {copy.activeJourneyLabel}
            </label>
            <select
              id="journey-selector"
              className="journey-select"
              value={selectedJourneyId || ''}
              onChange={(e) => onSelectJourney(e.target.value)}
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

          <div className="topbar-controls">
            <span className="conn-status-text">
              {isOffline
                ? 'Offline (Cached)'
                : health?.aws_live
                ? 'Connected · Live AWS'
                : `Local Runtime · ${health?.telemetry.active_schedules ?? 0} armed`}
            </span>

            <div className="lang-segmented" role="group" aria-label="Language toggle">
              <button
                type="button"
                className={`lang-seg-btn ${lang === 'en' ? 'active' : ''}`}
                onClick={() => onToggleLang('en')}
              >
                English
              </button>
              <button
                type="button"
                className={`lang-seg-btn ${lang === 'hi' ? 'active' : ''}`}
                onClick={() => onToggleLang('hi')}
              >
                हिंदी
              </button>
            </div>
            <details className="atmosphere-controls">
              <summary>
                <span className="atmosphere-status-dot" aria-hidden="true" />
                <span>{copy.atmospherePreviewLabel}</span>
                <strong>{themeLabels[theme]}</strong>
              </summary>
              <div className="atmosphere-popover">
                <label htmlFor="atmosphere-theme">{copy.atmosphereLabel}</label>
                <select
                  id="atmosphere-theme"
                  value={themeSetting}
                  onChange={(event) =>
                    onThemeSettingChange(event.target.value as AtmosphereThemeSetting)
                  }
                >
                  <option value="auto">{copy.atmosphereAuto}</option>
                  <option value="morning">{copy.atmosphereMorning}</option>
                  <option value="afternoon">{copy.atmosphereAfternoon}</option>
                  <option value="evening">{copy.atmosphereEvening}</option>
                  <option value="night">{copy.atmosphereNight}</option>
                </select>
                <span className="atmosphere-control-label">{copy.fogIntensityLabel}</span>
                <div className="fog-intensity-options" role="group" aria-label={copy.fogIntensityLabel}>
                  {(['light', 'moderate', 'dense'] as const).map((intensity) => (
                    <button
                      key={intensity}
                      type="button"
                      className={fogIntensity === intensity ? 'active' : ''}
                      aria-pressed={fogIntensity === intensity}
                      onClick={() => onFogIntensityChange(intensity)}
                    >
                      {copy[`fog${intensity[0].toUpperCase()}${intensity.slice(1)}`]}
                    </button>
                  ))}
                </div>
                <p>{copy.visualOnly}</p>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    onThemeSettingChange('auto');
                    onFogIntensityChange('moderate');
                  }}
                >
                  {copy.resetVisualPreview}
                </button>
              </div>
            </details>
          </div>
        </header>

        <main className="page-canvas">
          {isOffline && (
            <div className="notice-strip notice-offline" role="alert">
              <span>
                {copy.offlineBanner}
                {cachedAt ? ` · ${formatCacheAge(cachedAt)}` : ''}
              </span>
            </div>
          )}

          {!health?.aws_live && !isOffline && (
            <div className="notice-strip notice-sim">
              <span>{copy.localModeBanner}</span>
              <span className="quiet-meta tabular">
                Telemetry: {health?.telemetry.status || 'Checking...'} · Armed:{' '}
                {health?.telemetry.active_schedules ?? 0}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="notice-strip notice-error" role="alert">
              <span>{errorMsg}</span>
              <button type="button" className="btn btn-sm btn-secondary" onClick={onDismissError}>
                Dismiss
              </button>
            </div>
          )}

          {initialLoading && (
            <div className="notice-strip" role="status">Loading RailMist data…</div>
          )}
          {initialLoadFailed && !initialLoading && (
            <div className="notice-strip notice-error" role="alert">
              <span>RailMist could not load the latest data.</span>
              <button type="button" className="btn btn-sm btn-secondary" onClick={onRetryInitialLoad}>
                Retry
              </button>
            </div>
          )}

          {children}
        </main>

        <nav className="mobile-bottom-bar" aria-label="Mobile navigation">
          {PRIMARY_MOBILE_SECTIONS.map((sec) => {
            const Icon = SECTION_ICON[sec];
            return (
              <button
                key={sec}
                type="button"
                className={`mobile-tab-btn ${activeSection === sec ? 'active' : ''}`}
                onClick={() => selectAndCloseMore(sec)}
              >
                <Icon />
                <span>{labels[sec]}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`mobile-tab-btn ${isSecondaryActive || moreOpen ? 'active' : ''}`}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen((o) => !o)}
          >
            <IconMore />
            <span>{copy.moreLabel}</span>
          </button>
        </nav>

        {moreOpen && (
          <div
            className="mobile-more-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="More destinations"
            onClick={() => setMoreOpen(false)}
          >
            <div className="mobile-more-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="mobile-more-header">
                <strong style={{ fontSize: '0.96rem' }}>{copy.appTitle}</strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setMoreOpen(false)}
                >
                  Close
                </button>
              </div>
              {SECONDARY_MOBILE_SECTIONS.map((sec) => {
                const Icon = SECTION_ICON[sec];
                return (
                  <button
                    key={sec}
                    type="button"
                    className={`mobile-more-item ${activeSection === sec ? 'active' : ''}`}
                    onClick={() => selectAndCloseMore(sec)}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <Icon />
                      <span>{labels[sec]}</span>
                    </span>
                    <span className="quiet-meta" aria-hidden="true">→</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
