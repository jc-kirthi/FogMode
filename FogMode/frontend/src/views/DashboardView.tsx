import { useState } from 'react';
import type {
  DataSourceKind,
  FullReplayResult,
  JourneyDetailResponse,
  ProviderRegistryResponse,
  ReplayScenarioMeta,
  ReplayStepResult,
} from '../api/types';
import { UI_COPY, type Lang, type NavSection } from '../i18n/translations';
import { FreshnessPill } from '../components/FreshnessPill';
import { ReplayControlBar } from '../components/ReplayControlBar';
import { StateBadge } from '../components/StateBadge';
import {
  DelayTimelineChart,
  JourneyProgressBar,
  MarginPercentileChart,
  RiskTrendChart,
} from '../components/SvgCharts';

interface DashboardViewProps {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  providers: ProviderRegistryResponse | null;
  scenarios: ReplayScenarioMeta[];
  activeReplay: {
    scenarioId: string;
    journeyId: string;
    totalSteps: number;
    currentStep: number;
    steps: ReplayStepResult[];
  } | null;
  fullBenchmark: FullReplayResult | null;
  busy: boolean;
  onNavigate: (sec: NavSection) => void;
  onStartReplay: (scenarioId: string) => void;
  onNextStep: () => void;
  onRunAll: (scenarioId: string) => void;
  onIngestUpdate: (payload: {
    delayMinutes: number;
    ageMinutes: number;
    leg2DelayMinutes: number;
    source: DataSourceKind;
  }) => Promise<void>;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function DashboardView({
  lang,
  detail,
  providers,
  scenarios,
  activeReplay,
  fullBenchmark,
  busy,
  onNavigate,
  onStartReplay,
  onNextStep,
  onRunAll,
  onIngestUpdate,
}: DashboardViewProps) {
  const copy = UI_COPY[lang];
  const [quickDelay, setQuickDelay] = useState(14);
  const [quickLeg2Delay, setQuickLeg2Delay] = useState(0);
  const [quickAge, setQuickAge] = useState(2);

  const assessment = detail?.latest_assessment || null;
  const journey = detail?.journey || null;
  const topAlt = assessment?.alternatives?.[0] || null;

  return (
    <>
      <ReplayControlBar
        lang={lang}
        scenarios={scenarios}
        activeReplay={activeReplay}
        fullBenchmark={fullBenchmark}
        busy={busy}
        onStartReplay={onStartReplay}
        onNextStep={onNextStep}
        onRunAll={onRunAll}
      />

      {!detail || !journey || !assessment ? (
        <div className="card">
          <h2 className="section-title">{copy.noJourneyTitle}</h2>
          <p className="muted" style={{ marginTop: 8 }}>
            {copy.noJourneyBody}
          </p>
          <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate('my-journey')}
            >
              {copy.createJourneyBtn}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => onStartReplay('ananya_winter_fog')}
            >
              {copy.replayPrompt}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Hero Decision Card (PPT Slide 06) */}
          <section className={`card hero-card hero-${assessment.state}`}>
            <div className="section-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <StateBadge state={assessment.state} />
                  <FreshnessPill
                    freshness={assessment.leg1_freshness}
                    dataLabel={assessment.data_label}
                  />
                </div>
                <div className="hero-number tabular">
                  {Math.round(assessment.p_miss * 100)}% {copy.missRiskLabel}
                </div>
                <p style={{ margin: '4px 0 0', fontWeight: 600 }}>{assessment.headline}</p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                <span className="pill pill-neutral">
                  {journey.armed ? 'Monitoring ARMED (EventBridge)' : `Status: ${journey.status}`}
                </span>
                <span className="pill pill-neutral">
                  {providers?.live_feed_connected
                    ? 'Live Rail Feed Connected'
                    : 'Feed: Simulation / Manual (No Live Rail API)'}
                </span>
                <span className="muted tabular">
                  Monte Carlo: {assessment.sample_count.toLocaleString()} trials
                </span>
              </div>
            </div>

            <div className="grid-4" style={{ marginTop: 16 }}>
              <div className="kpi-box">
                <div className="kpi-label">{copy.expectedArrivalLeg1}</div>
                <div className="kpi-value tabular">
                  {formatTime(
                    new Date(
                      new Date(journey.leg1.scheduled_arrival).getTime() +
                        assessment.leg1_expected_delay_minutes * 60000
                    ).toISOString()
                  )}{' '}
                  <span className="muted">(+{assessment.leg1_expected_delay_minutes}m)</span>
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">{copy.leg2Departure}</div>
                <div className="kpi-value tabular">
                  {formatTime(
                    new Date(
                      new Date(journey.leg2.scheduled_departure).getTime() +
                        assessment.leg2_expected_delay_minutes * 60000
                    ).toISOString()
                  )}{' '}
                  <span className="muted">(+{assessment.leg2_expected_delay_minutes}m)</span>
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">{copy.transferLabel}</div>
                <div className="kpi-value tabular">
                  {assessment.transfer.min_minutes}–{assessment.transfer.max_minutes} min
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">
                  {copy.remainingMargin} · {copy.fogSeverityLabel}
                </div>
                <div className="kpi-value tabular">
                  {assessment.margin_p50_minutes}m · {assessment.fog.severity.replace('_', ' ')}
                </div>
              </div>
            </div>

            <JourneyProgressBar journey={journey} assessment={assessment} />
          </section>

          {/* Visualizations: Risk Trend, Delay Timeline, Margin Percentile */}
          <div className="grid-3">
            <section className="card">
              <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Risk Trend</h3>
              <p className="muted" style={{ margin: '2px 0 8px', fontSize: '0.8rem' }}>
                P(miss) across recorded evaluations
              </p>
              <RiskTrendChart assessments={detail.assessment_history || [assessment]} />
            </section>
            <section className="card">
              <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Train Delay Timeline</h3>
              <p className="muted" style={{ margin: '2px 0 8px', fontSize: '0.8rem' }}>
                Leg 1 vs Leg 2 delay progression (min)
              </p>
              <DelayTimelineChart assessments={detail.assessment_history || [assessment]} />
            </section>
            <section className="card">
              <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Connection Margin Spread</h3>
              <p className="muted" style={{ margin: '2px 0 8px', fontSize: '0.8rem' }}>
                p10 / p50 / p90 vs {journey.boarding_cutoff_minutes}m cutoff (buffer {assessment.scheduled_buffer_minutes}m)
              </p>
              <MarginPercentileChart assessment={assessment} />
            </section>
          </div>

          <div className="grid-2">
            {/* Why we think so */}
            <section className="card">
              <div className="section-header">
                <h2 className="section-title">{copy.whyWeThinkSo}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('connection-risk')}
                >
                  {copy.fullRiskBreakdown}
                </button>
              </div>
              <ul className="why-list">
                {assessment.why_factors.map((factor, idx) => (
                  <li key={idx}>{factor}</li>
                ))}
              </ul>
              <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                <strong>Alert Policy:</strong> {assessment.alert_decision.threshold_explanation}
              </p>
            </section>

            {/* Recommended Action & Backup */}
            <section className="card">
              <div className="section-header">
                <h2 className="section-title">{copy.recommendedAction}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('alternatives')}
                >
                  {copy.allAlternatives}
                </button>
              </div>

              {topAlt ? (
                <div className="kpi-box" style={{ marginTop: 12 }}>
                  <div className="section-header">
                    <div>
                      <strong style={{ fontSize: '1.05rem' }}>
                        {topAlt.train_number} · {topAlt.train_name}
                      </strong>
                      <div className="muted">
                        Departs {formatTime(topAlt.expected_departure)} → Arrives{' '}
                        {formatTime(topAlt.expected_arrival)}
                      </div>
                    </div>
                    <span className="pill pill-live tabular">
                      {Math.round(topAlt.catch_probability * 100)}% {copy.catchProb}
                    </span>
                  </div>
                  <div style={{ marginTop: 8, display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.86rem' }}>
                    <span>
                      <strong>{copy.waitTime}:</strong> {Math.round(topAlt.wait_minutes)} min
                    </span>
                    <span>
                      <strong>Platform:</strong> {topAlt.platform_display}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="muted" style={{ marginTop: 12 }}>
                  No backup candidate trains configured for this journey yet. Add alternatives in My Journey or Alternative Trains.
                </p>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onNavigate('what-if')}
                >
                  Open What-If Simulator
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('fog-intelligence')}
                >
                  Fog &amp; Platform Assistant
                </button>
              </div>
            </section>
          </div>

          <div className="grid-2">
            {/* Journey Summary & Manual Update Ingest */}
            <section className="card">
              <h2 className="section-title">Journey Summary</h2>
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>
                  <strong>Leg 1:</strong> {journey.leg1.train_number} {journey.leg1.train_name} (
                  {journey.leg1.origin_station} → {journey.leg1.destination_station}, arr{' '}
                  {formatTime(journey.leg1.scheduled_arrival)})
                </div>
                <div>
                  <strong>Leg 2:</strong> {journey.leg2.train_number} {journey.leg2.train_name} (
                  {journey.leg2.origin_station} → {journey.leg2.destination_station}, dep{' '}
                  {formatTime(journey.leg2.scheduled_departure)})
                </div>
                <div className="muted">
                  Junction: <strong>{journey.junction_station}</strong> · Cutoff:{' '}
                  {journey.boarding_cutoff_minutes} min · Profile:{' '}
                  {[
                    journey.traveller.elderly && 'Elderly',
                    journey.traveller.luggage_count > 0 && `${journey.traveller.luggage_count} bags`,
                    journey.traveller.wheelchair && 'Wheelchair',
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Standard traveller'}
                </div>
              </div>

              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-fog)' }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  Inject Train Observation (Simulation / Manual Feed)
                </strong>
                <div className="field-grid" style={{ marginTop: 8 }}>
                  <div className="field">
                    <label htmlFor="q-delay">Leg 1 delay (min)</label>
                    <input
                      id="q-delay"
                      type="number"
                      min={0}
                      max={360}
                      value={quickDelay}
                      onChange={(e) => setQuickDelay(Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="q-leg2">Leg 2 delay (min)</label>
                    <input
                      id="q-leg2"
                      type="number"
                      min={0}
                      max={360}
                      value={quickLeg2Delay}
                      onChange={(e) => setQuickLeg2Delay(Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="q-age">Update age (min)</label>
                    <input
                      id="q-age"
                      type="number"
                      min={0}
                      max={90}
                      value={quickAge}
                      onChange={(e) => setQuickAge(Number(e.target.value))}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 10 }}
                  disabled={busy}
                  onClick={() =>
                    onIngestUpdate({
                      delayMinutes: quickDelay,
                      ageMinutes: quickAge,
                      leg2DelayMinutes: quickLeg2Delay,
                      source: 'SIMULATION_REPLAY',
                    })
                  }
                >
                  Send Simulated Observation Through Ingest Pipeline
                </button>
              </div>
            </section>

            {/* Recent Notifications */}
            <section className="card">
              <div className="section-header">
                <h2 className="section-title">{copy.recentNotifications}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('notifications')}
                >
                  {copy.allAlerts} ({detail.notifications.length}) →
                </button>
              </div>

              {detail.notifications.length === 0 ? (
                <p className="muted" style={{ marginTop: 12 }}>
                  No alerts dispatched yet. Dhundh suppresses noise until risk crosses cost-based thresholds.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                  {detail.notifications.slice(0, 3).map((n) => (
                    <div key={n.notification_id} className="kpi-box">
                      <div className="section-header">
                        <strong style={{ fontSize: '0.88rem' }}>{n.subject}</strong>
                        <span className="pill pill-neutral">{n.delivery_mode}</span>
                      </div>
                      <p className="muted" style={{ margin: '6px 0 0', whiteSpace: 'pre-line' }}>
                        {n.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
