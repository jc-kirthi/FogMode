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
import { JourneyTimeline } from '../components/JourneyTimeline';
import { ReplayControlBar } from '../components/ReplayControlBar';
import { StateBadge } from '../components/StateBadge';
import { DelayTimelineChart, RiskTrendChart } from '../components/SvgCharts';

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
  const explanation = detail?.decision_explanation || null;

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
        <section className="panel">
          <h2 className="section-title">{copy.noJourneyTitle}</h2>
          <p className="muted" style={{ marginTop: 8, maxWidth: 640 }}>
            {copy.noJourneyBody}
          </p>
          <div className="action-row" style={{ marginTop: 16 }}>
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
        </section>
      ) : (
        <>
          {/* Primary Verdict & Journey Schematic */}
          <section className={`verdict-band verdict-${assessment.state}`}>
            <div className="verdict-header">
              <div>
                <h1 className="editorial-title" style={{ fontSize: '1.45rem' }}>
                  {journey.title}
                </h1>
                <div className="verdict-route-line">
                  <span className="verdict-station-code">{journey.leg1.origin_station}</span>
                  <span aria-hidden="true">→</span>
                  <span className="verdict-station-code">{journey.junction_station}</span>
                  <span aria-hidden="true">→</span>
                  <span className="verdict-station-code">{journey.leg2.destination_station}</span>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span className="mono">{journey.leg1.train_number}</span>
                  <span>to</span>
                  <span className="mono">{journey.leg2.train_number}</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <StateBadge state={assessment.state} />
                <div className="meta-line">
                  <span>{journey.armed ? 'Monitoring armed' : `Status: ${journey.status}`}</span>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span>
                    {providers?.live_feed_connected ? 'Live rail feed' : 'Simulation / manual feed'}
                  </span>
                </div>
              </div>
            </div>

            <div className="verdict-body">
              <div className="verdict-prob-block">
                <FreshnessPill
                  freshness={assessment.leg1_freshness}
                  dataLabel={assessment.data_label}
                />
                <div className={`verdict-big-num verdict-num-${assessment.state}`}>
                  {Math.round(assessment.p_miss * 100)}%
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>{copy.missRiskLabel}</div>
                <p className="muted" style={{ margin: '6px 0 0' }}>
                  {assessment.headline}
                </p>
                <div className="quiet-meta tabular" style={{ marginTop: 10 }}>
                  {copy.fogSeverityLabel}: <strong>{assessment.fog.severity.replace('_', ' ')}</strong> ·{' '}
                  {assessment.sample_count.toLocaleString()} trials
                </div>
              </div>

              <div>
                <JourneyTimeline journey={journey} assessment={assessment} />
              </div>
            </div>
          </section>

          {/* Prominent Recommendation Area: What is happening / Why / What to do next */}
          <div className="split-2">
            <section className="panel">
              <div className="header-row" style={{ alignItems: 'center' }}>
                <h2 className="section-title">{copy.whatIsHappening} &amp; {copy.whyItMatters}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('connection-risk')}
                >
                  {copy.fullRiskBreakdown}
                </button>
              </div>

              {explanation && (
                <p style={{ marginTop: 12, marginBottom: 10, fontWeight: 500 }}>
                  {explanation.narrative}
                </p>
              )}

              <ul className="editorial-list" style={{ marginTop: 10 }}>
                {assessment.why_factors.map((factor, idx) => (
                  <li key={idx}>{factor}</li>
                ))}
              </ul>

              <hr className="panel-divider" />
              <div className="muted">
                <strong style={{ color: 'var(--ink-primary)' }}>Alert rule:</strong>{' '}
                {assessment.alert_decision.threshold_explanation}
              </div>
            </section>

            <section className="panel">
              <div className="header-row" style={{ alignItems: 'center' }}>
                <h2 className="section-title">{copy.whatToDoNext}</h2>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('alternatives')}
                >
                  {copy.allAlternatives}
                </button>
              </div>

              {explanation && (
                <p style={{ marginTop: 12, marginBottom: 12, fontWeight: 600 }}>
                  {explanation.next_action}
                </p>
              )}

              {topAlt ? (
                <div className="panel-subtle">
                  <div className="header-row" style={{ alignItems: 'center' }}>
                    <div>
                      <div className="quiet-meta" style={{ fontWeight: 700 }}>
                        Recommended backup (#1)
                      </div>
                      <div style={{ fontSize: '1.02rem', fontWeight: 700, marginTop: 2 }}>
                        <span className="mono">{topAlt.train_number}</span> · {topAlt.train_name}
                      </div>
                    </div>
                    <span className="signal-tag signal-CALM tabular">
                      {Math.round(topAlt.catch_probability * 100)}% {copy.catchProb}
                    </span>
                  </div>

                  <div className="meta-line" style={{ marginTop: 10 }}>
                    <span>
                      Dep <strong className="mono">{formatTime(topAlt.expected_departure)}</strong>
                    </span>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span>
                      Arr <strong className="mono">{formatTime(topAlt.expected_arrival)}</strong>
                    </span>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span>
                      {copy.waitTime}: <strong className="tabular">{Math.round(topAlt.wait_minutes)} min</strong>
                    </span>
                    <span className="meta-sep" aria-hidden="true">·</span>
                    <span>{topAlt.platform_display}</span>
                  </div>
                </div>
              ) : (
                <p className="muted" style={{ marginTop: 12 }}>
                  No backup candidate trains attached yet. Add candidates in My Journey or Alternative Trains.
                </p>
              )}

              <div className="action-row" style={{ marginTop: 16 }}>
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

          {/* Selective Visualizations (Risk Trend & Delay Progression) */}
          <div className="split-2">
            <section className="panel">
              <h3 className="subsection-title">Miss Risk Progression</h3>
              <p className="quiet-meta" style={{ margin: '2px 0 10px' }}>
                Connection risk across recorded dispatches
              </p>
              <RiskTrendChart assessments={detail.assessment_history || [assessment]} />
            </section>

            <section className="panel">
              <h3 className="subsection-title">Train Delay Timeline</h3>
              <p className="quiet-meta" style={{ margin: '2px 0 10px' }}>
                Inbound vs connecting train delay progression (minutes)
              </p>
              <DelayTimelineChart assessments={detail.assessment_history || [assessment]} />
            </section>
          </div>

          {/* Manual Observation Injection + Recent Alerts */}
          <div className="split-2">
            <section className="panel">
              <h2 className="section-title">{copy.journeySummary}</h2>
              <div className="meta-line" style={{ marginTop: 10 }}>
                <span>
                  Leg 1: <strong className="mono">{journey.leg1.train_number}</strong> {journey.leg1.train_name}
                </span>
                <span className="meta-sep" aria-hidden="true">·</span>
                <span>
                  Leg 2: <strong className="mono">{journey.leg2.train_number}</strong> {journey.leg2.train_name}
                </span>
              </div>
              <div className="quiet-meta" style={{ marginTop: 6 }}>
                Traveller:{' '}
                {[
                  journey.traveller.elderly && 'Elderly',
                  journey.traveller.luggage_count > 0 && `${journey.traveller.luggage_count} bags`,
                  journey.traveller.wheelchair && 'Wheelchair',
                ]
                  .filter(Boolean)
                  .join(', ') || 'Standard passenger'}
              </div>

              <hr className="panel-divider" />

              <strong style={{ fontSize: '0.9rem' }}>
                Inject Train Observation (Simulation / Manual Feed)
              </strong>
              <div className="field-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <label htmlFor="q-delay">Train 1 delay (min)</label>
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
                  <label htmlFor="q-leg2">Train 2 delay (min)</label>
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
                  <label htmlFor="q-age">Observation age (min)</label>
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
                style={{ marginTop: 12 }}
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
                Send Observation Through Ingest Pipeline
              </button>
            </section>

            <section className="panel">
              <div className="header-row" style={{ alignItems: 'center' }}>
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
                <p className="muted" style={{ marginTop: 14 }}>
                  No alerts dispatched yet. RailMist suppresses alert noise until connection risk crosses decision thresholds.
                </p>
              ) : (
                <div className="inbox-list" style={{ marginTop: 14 }}>
                  {detail.notifications.slice(0, 3).map((n) => (
                    <div key={n.notification_id} className="inbox-row">
                      <div className="header-row" style={{ alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{n.subject}</strong>
                        <span className="quiet-meta">{n.delivery_mode}</span>
                      </div>
                      <p className="muted" style={{ margin: 0, whiteSpace: 'pre-line' }}>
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
