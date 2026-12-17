import type { Journey, RiskAssessment } from '../api/types';

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function JourneyTimeline({
  journey,
  assessment,
}: {
  journey: Journey;
  assessment: RiskAssessment;
}) {
  const schedArr1 = new Date(journey.leg1.scheduled_arrival);
  const expArr1 = new Date(schedArr1.getTime() + assessment.leg1_expected_delay_minutes * 60000);
  const schedDep2 = new Date(journey.leg2.scheduled_departure);
  const expDep2 = new Date(schedDep2.getTime() + assessment.leg2_expected_delay_minutes * 60000);
  const readyTime = new Date(expArr1.getTime() + assessment.transfer.mode_minutes * 60000);
  const cutoffTime = new Date(expDep2.getTime() - journey.boarding_cutoff_minutes * 60000);

  const pfFrom =
    journey.leg1.platform_verified && journey.leg1.platform
      ? `PF ${journey.leg1.platform}`
      : 'PF unverified';
  const pfTo =
    journey.leg2.platform_verified && journey.leg2.platform
      ? `PF ${journey.leg2.platform}`
      : 'PF unverified';

  const marginColor =
    assessment.margin_p50_minutes >= 8
      ? 'var(--signal-calm)'
      : assessment.margin_p50_minutes >= 0
      ? 'var(--signal-watch)'
      : 'var(--signal-act)';

  const usedPct = Math.min(
    100,
    Math.max(
      8,
      Math.round(
        ((assessment.leg1_expected_delay_minutes + assessment.transfer.mode_minutes) /
          Math.max(1, assessment.scheduled_buffer_minutes + assessment.leg2_expected_delay_minutes)) *
          100
      )
    )
  );

  return (
    <div>
      <div className="rail-timeline">
        <div className="rail-leg-block">
          <div className="rail-leg-head">
            <span className="rail-train-no">
              {journey.leg1.train_number} · {journey.leg1.train_name}
            </span>
            <span className="quiet-meta mono">{pfFrom}</span>
          </div>
          <div className="muted">
            {journey.leg1.origin_station} → <strong>{journey.junction_station}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
            <span className="rail-time-big">{formatClock(expArr1.toISOString())}</span>
            <span className="quiet-meta tabular">
              Sched {formatClock(journey.leg1.scheduled_arrival)} (
              {assessment.leg1_expected_delay_minutes > 0
                ? `+${assessment.leg1_expected_delay_minutes}m late`
                : 'on time'}
              )
            </span>
          </div>
        </div>

        <div className="rail-transfer-node">
          <div className="quiet-meta" style={{ fontWeight: 700 }}>
            Transfer at {journey.junction_station}
          </div>
          <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: 3 }}>
            {assessment.transfer.min_minutes}–{assessment.transfer.max_minutes} min
          </div>
          <div className="quiet-meta tabular" style={{ marginTop: 2 }}>
            Ready {formatClock(readyTime.toISOString())} · Cutoff {journey.boarding_cutoff_minutes}m
          </div>
        </div>

        <div className="rail-leg-block">
          <div className="rail-leg-head">
            <span className="rail-train-no">
              {journey.leg2.train_number} · {journey.leg2.train_name}
            </span>
            <span className="quiet-meta mono">{pfTo}</span>
          </div>
          <div className="muted">
            <strong>{journey.junction_station}</strong> → {journey.leg2.destination_station}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
            <span className="rail-time-big">{formatClock(expDep2.toISOString())}</span>
            <span className="quiet-meta tabular">
              Sched {formatClock(journey.leg2.scheduled_departure)} (
              {assessment.leg2_expected_delay_minutes > 0
                ? `+${assessment.leg2_expected_delay_minutes}m`
                : 'on time'}
              )
            </span>
          </div>
        </div>
      </div>

      <div className="rail-margin-bar-wrap" style={{ marginTop: 14, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-hairline)' }}>
        <div className="header-row" style={{ fontSize: '0.82rem', marginBottom: 8, alignItems: 'center' }}>
          <span>
            Median margin after transfer: <strong className="tabular">{assessment.margin_p50_minutes} min</strong>{' '}
            <span className="quiet-meta">(Boarding closes {formatClock(cutoffTime.toISOString())})</span>
          </span>
          <span className="quiet-meta tabular">
            Scheduled buffer: {assessment.scheduled_buffer_minutes} min
          </span>
        </div>
        <div className="bar-track" style={{ height: 10 }}>
          <div
            className="bar-fill"
            style={{ width: `${usedPct}%`, background: marginColor }}
          />
        </div>
      </div>
    </div>
  );
}
