import type { FullReplayResult, ReplayScenarioMeta, ReplayStepResult } from '../api/types';
import { UI_COPY, type Lang } from '../i18n/translations';
import { StateBadge } from './StateBadge';

interface ReplayControlBarProps {
  lang: Lang;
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
  onStartReplay: (scenarioId: string) => void;
  onNextStep: () => void;
  onRunAll: (scenarioId: string) => void;
}

export function ReplayControlBar({
  lang,
  scenarios,
  activeReplay,
  fullBenchmark,
  busy,
  onStartReplay,
  onNextStep,
  onRunAll,
}: ReplayControlBarProps) {
  const copy = UI_COPY[lang];
  const canStepNext =
    activeReplay !== null && activeReplay.currentStep + 1 < activeReplay.totalSteps;
  const latestStep = activeReplay?.steps[activeReplay.steps.length - 1];

  return (
    <section className="panel-subtle" aria-label={copy.replayTitle}>
      <div className="header-row">
        <div style={{ maxWidth: 640 }}>
          <div className="meta-line" style={{ marginBottom: 4 }}>
            <strong style={{ color: 'var(--ink-primary)', fontSize: '0.94rem' }}>
              {copy.replayTitle}
            </strong>
            <span className="meta-sep" aria-hidden="true">·</span>
            <span className="meta-tag-sim">{copy.replaySimBadge}</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {copy.replaySubtitle}
          </p>
        </div>

        <div className="action-row">
          {scenarios.map((sc) => (
            <div key={sc.scenario_id} className="action-row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => onStartReplay(sc.scenario_id)}
              >
                {sc.scenario_id === 'ananya_winter_fog'
                  ? "Step: Ananya's Fog Night"
                  : 'Step: Platform Shift'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => onRunAll(sc.scenario_id)}
              >
                Run All
              </button>
            </div>
          ))}
        </div>
      </div>

      {activeReplay && latestStep && (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border-hairline)' }}>
          <div className="header-row" style={{ alignItems: 'center' }}>
            <div className="muted">
              Dispatch {activeReplay.currentStep + 1} of {activeReplay.totalSteps} ·{' '}
              <strong className="mono" style={{ color: 'var(--ink-primary)' }}>
                {latestStep.clock_label}
              </strong>{' '}
              — {latestStep.description}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !canStepNext}
              onClick={onNextStep}
            >
              {canStepNext ? copy.advanceStep : copy.replayComplete}
            </button>
          </div>

          <div className="replay-strip">
            {activeReplay.steps.map((st, idx) => {
              const isCurrent = idx === activeReplay.steps.length - 1;
              return (
                <div
                  key={st.step_index}
                  className={`replay-step-cell ${isCurrent ? 'current' : ''}`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontWeight: 700, fontSize: '0.8rem' }}>
                      {st.clock_label}
                    </span>
                    <span className="tabular quiet-meta" style={{ fontWeight: 700 }}>
                      {Math.round(st.assessment.p_miss * 100)}%
                    </span>
                  </div>
                  <StateBadge state={st.assessment.state} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {fullBenchmark && (
        <div
          className="meta-line"
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-hairline)',
            width: '100%',
          }}
        >
          <span>
            Alerts sent:{' '}
            <strong className="tabular">
              {fullBenchmark.benchmark_comparison.dhundh_notifications_sent}
            </strong>{' '}
            (deduplicated)
          </span>
          <span className="meta-sep" aria-hidden="true">·</span>
          <span>
            First warning lead:{' '}
            <strong className="tabular">
              {fullBenchmark.benchmark_comparison.dhundh_first_warning_lead_minutes}m
            </strong>{' '}
            before Leg 2
          </span>
          <span className="meta-sep" aria-hidden="true">·</span>
          <span>
            Naive (&gt;15m) alerts:{' '}
            <strong className="tabular">
              {fullBenchmark.benchmark_comparison.naive_alerts_triggered}
            </strong>
          </span>
          <span className="meta-sep" aria-hidden="true">·</span>
          <span>
            Stale blind spots:{' '}
            <strong className="tabular">
              {fullBenchmark.benchmark_comparison.naive_stale_blind_spots}
            </strong>
          </span>
        </div>
      )}
    </section>
  );
}
