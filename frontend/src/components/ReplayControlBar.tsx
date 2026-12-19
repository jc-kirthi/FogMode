import type { FullReplayResult, ReplayScenarioMeta, ReplayStepResult } from '../api/types';
import { StateBadge } from './StateBadge';

interface ReplayControlBarProps {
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
  scenarios,
  activeReplay,
  fullBenchmark,
  busy,
  onStartReplay,
  onNextStep,
  onRunAll,
}: ReplayControlBarProps) {
  const canStepNext =
    activeReplay !== null && activeReplay.currentStep + 1 < activeReplay.totalSteps;

  return (
    <div className="card" style={{ background: '#f8fafc' }}>
      <div className="section-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong>Fog-Night Replay Mode</strong>
            <span className="pill pill-sim">SIMULATION · NOT LIVE RAIL FEED</span>
          </div>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Replays scripted winter fog nights through the real ingest → 2,000-trial risk engine → EventBridge → SNS pipeline.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {scenarios.map((sc) => (
            <div key={sc.scenario_id} style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => onStartReplay(sc.scenario_id)}
              >
                Step Replay: {sc.scenario_id === 'ananya_winter_fog' ? "Ananya's Fog Night" : 'Platform Shift'}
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

      {activeReplay && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-fog)' }}>
          <div className="section-header">
            <span className="muted">
              Step {activeReplay.currentStep + 1} of {activeReplay.totalSteps}:{' '}
              <strong>{activeReplay.steps[activeReplay.steps.length - 1]?.clock_label}</strong> —{' '}
              {activeReplay.steps[activeReplay.steps.length - 1]?.description}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !canStepNext}
              onClick={onNextStep}
            >
              {canStepNext ? 'Advance Next Update →' : 'Replay Complete'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            {activeReplay.steps.map((st) => (
              <div
                key={st.step_index}
                className="kpi-box"
                style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <span className="tabular" style={{ fontWeight: 700, fontSize: '0.8rem' }}>
                  {st.clock_label}
                </span>
                <StateBadge state={st.assessment.state} />
                <span className="tabular muted" style={{ fontSize: '0.78rem' }}>
                  {Math.round(st.assessment.p_miss * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {fullBenchmark && (
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-fog)',
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
            fontSize: '0.84rem',
          }}
        >
          <span>
            <strong>Dhundh alerts sent:</strong> {fullBenchmark.benchmark_comparison.dhundh_notifications_sent} (deduplicated)
          </span>
          <span>
            <strong>First warning lead time:</strong>{' '}
            {fullBenchmark.benchmark_comparison.dhundh_first_warning_lead_minutes} min before Leg 2
          </span>
          <span>
            <strong>Naive (&gt;15m) alerts:</strong> {fullBenchmark.benchmark_comparison.naive_alerts_triggered} ·{' '}
            <strong>Stale blind spots:</strong> {fullBenchmark.benchmark_comparison.naive_stale_blind_spots}
          </span>
        </div>
      )}
    </div>
  );
}
