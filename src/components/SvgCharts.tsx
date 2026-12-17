import type { FogIntelligenceResponse, Journey, RiskAssessment } from '../api/types';

export function MarginPercentileChart({ assessment }: { assessment: RiskAssessment }) {
  const minVal = Math.min(-30, assessment.margin_p10_minutes - 5);
  const maxVal = Math.max(35, assessment.margin_p90_minutes + 5);
  const span = Math.max(1, maxVal - minVal);
  const toX = (val: number) => 24 + ((val - minVal) / span) * 312;

  const zeroX = toX(0);
  const p10X = toX(assessment.margin_p10_minutes);
  const p50X = toX(assessment.margin_p50_minutes);
  const p90X = toX(assessment.margin_p90_minutes);

  const p10Close = Math.abs(p50X - p10X) < 54;
  const p90Close = Math.abs(p90X - p50X) < 54;

  return (
    <svg
      viewBox="0 0 360 102"
      width="100%"
      height="102"
      role="img"
      aria-label="Monte Carlo connection margin percentiles p10 to p90"
    >
      <rect x="24" y="36" width="312" height="8" rx="4" fill="#eeede6" />
      <rect
        x={Math.min(p10X, p90X)}
        y="32"
        width={Math.max(4, Math.abs(p90X - p10X))}
        height="16"
        rx="4"
        fill="#1d3e5e"
        opacity="0.22"
      />
      <line x1={zeroX} y1="16" x2={zeroX} y2="62" stroke="#b42318" strokeDasharray="3 3" strokeWidth="1.8" />
      <text x={zeroX} y="12" textAnchor="middle" fontSize="9.5" fill="#b42318" fontWeight="700">
        Cutoff (0m)
      </text>

      <circle cx={p10X} cy="40" r="4.5" fill="#43505e" />
      <circle cx={p50X} cy="40" r="6" fill="#141c24" />
      <circle cx={p90X} cy="40" r="4.5" fill="#146c43" />

      <text x={p10X} y={p10Close ? 94 : 78} textAnchor="middle" fontSize="9.5" fill="#43505e">
        p10: {assessment.margin_p10_minutes}m
      </text>
      <text x={p50X} y="78" textAnchor="middle" fontSize="10" fill="#141c24" fontWeight="700">
        p50: {assessment.margin_p50_minutes}m
      </text>
      <text x={p90X} y={p90Close ? 94 : 78} textAnchor="middle" fontSize="9.5" fill="#146c43">
        p90: {assessment.margin_p90_minutes}m
      </text>
    </svg>
  );
}

export function UncertaintyCurveChart({
  curve,
}: {
  curve: FogIntelligenceResponse['age_uncertainty_curve'];
}) {
  if (!curve.length) return null;
  const maxSpread = Math.max(25, ...curve.map((p) => p.uncertainty_spread_minutes));
  const width = 420;
  const height = 165;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xFor = (idx: number) =>
    padL + (idx / Math.max(1, curve.length - 1)) * innerW;
  const ySpread = (s: number) => padT + innerH - (s / maxSpread) * innerH;
  const yRisk = (p: number) => padT + innerH - p * innerH;

  const spreadPath = curve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${ySpread(pt.uncertainty_spread_minutes)}`)
    .join(' ');
  const riskPath = curve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yRisk(pt.p_miss)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="170"
      role="img"
      aria-label="Uncertainty spread and miss risk growth as observation ages"
    >
      <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="#dad8cf" />
      <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="#dad8cf" />

      <path d={spreadPath} fill="none" stroke="#1d3e5e" strokeWidth="2.4" />
      <path d={riskPath} fill="none" stroke="#a15c07" strokeWidth="2.4" strokeDasharray="4 3" />

      {curve.map((pt, i) => (
        <g key={pt.age_minutes}>
          <circle cx={xFor(i)} cy={ySpread(pt.uncertainty_spread_minutes)} r="4" fill="#1d3e5e" />
          <circle cx={xFor(i)} cy={yRisk(pt.p_miss)} r="3.5" fill="#a15c07" />
          <text x={xFor(i)} y={height - 10} textAnchor="middle" fontSize="9.5" fill="#43505e">
            {pt.age_minutes}m
          </text>
        </g>
      ))}

      <text x={padL + 4} y={12} fontSize="9.5" fill="#1d3e5e" fontWeight="700">
        — Uncertainty spread (min)
      </text>
      <text x={padL + 170} y={12} fontSize="9.5" fill="#a15c07" fontWeight="700">
        -- P(miss)
      </text>
    </svg>
  );
}

export function RiskTrendChart({ assessments }: { assessments: RiskAssessment[] }) {
  if (!assessments.length) {
    return (
      <p className="muted" style={{ margin: '10px 0 0' }}>
        Risk trend will appear once evaluations are recorded.
      </p>
    );
  }
  const width = 420;
  const height = 155;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xFor = (idx: number) =>
    assessments.length === 1
      ? padL + innerW / 2
      : padL + (idx / (assessments.length - 1)) * innerW;
  const yFor = (p: number) => padT + innerH - Math.min(1, Math.max(0, p)) * innerH;

  const path = assessments
    .map((a, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yFor(a.p_miss)}`)
    .join(' ');

  const colorMap: Record<string, string> = {
    CALM: '#146c43',
    WATCH: '#a15c07',
    ACT: '#b42318',
    UNKNOWN: '#4b5563',
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="155"
      role="img"
      aria-label="Connection miss probability trend across evaluations"
    >
      <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="#dad8cf" />
      <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="#dad8cf" />

      <line
        x1={padL}
        y1={yFor(0.5)}
        x2={padL + innerW}
        y2={yFor(0.5)}
        stroke="#f5c2be"
        strokeDasharray="3 3"
      />
      <text x={padL + 4} y={yFor(0.5) - 3} fontSize="8.5" fill="#b42318">
        50% ACT
      </text>

      <line
        x1={padL}
        y1={yFor(0.15)}
        x2={padL + innerW}
        y2={yFor(0.15)}
        stroke="#f2d29b"
        strokeDasharray="3 3"
      />
      <text x={padL + 4} y={yFor(0.15) - 3} fontSize="8.5" fill="#a15c07">
        15% WATCH
      </text>

      {assessments.length > 1 && <path d={path} fill="none" stroke="#141c24" strokeWidth="2.2" />}

      {assessments.map((a, i) => {
        const timeStr = new Date(a.evaluated_at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        return (
          <g key={`${a.evaluated_at}-${i}`}>
            <circle
              cx={xFor(i)}
              cy={yFor(a.p_miss)}
              r="4.5"
              fill={colorMap[a.state] || '#141c24'}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
            <text
              x={xFor(i)}
              y={yFor(a.p_miss) - 8}
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="700"
              fill={colorMap[a.state] || '#141c24'}
            >
              {Math.round(a.p_miss * 100)}%
            </text>
            <text x={xFor(i)} y={height - 8} textAnchor="middle" fontSize="8.5" fill="#647280">
              {timeStr}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DelayTimelineChart({ assessments }: { assessments: RiskAssessment[] }) {
  if (!assessments.length) return null;
  const maxDelay = Math.max(
    30,
    ...assessments.map((a) => Math.max(a.leg1_expected_delay_minutes, a.leg2_expected_delay_minutes))
  );
  const width = 420;
  const height = 155;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xFor = (idx: number) =>
    assessments.length === 1
      ? padL + innerW / 2
      : padL + (idx / (assessments.length - 1)) * innerW;
  const yFor = (m: number) => padT + innerH - (Math.max(0, m) / maxDelay) * innerH;

  const l1Path = assessments
    .map((a, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yFor(a.leg1_expected_delay_minutes)}`)
    .join(' ');
  const l2Path = assessments
    .map((a, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yFor(a.leg2_expected_delay_minutes)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height="155"
      role="img"
      aria-label="Leg 1 and Leg 2 delay timeline"
    >
      <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="#dad8cf" />
      <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="#dad8cf" />

      {assessments.length > 1 && (
        <>
          <path d={l1Path} fill="none" stroke="#b42318" strokeWidth="2.2" />
          <path d={l2Path} fill="none" stroke="#146c43" strokeWidth="2.2" strokeDasharray="4 3" />
        </>
      )}

      {assessments.map((a, i) => {
        const timeStr = new Date(a.evaluated_at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        return (
          <g key={`${a.evaluated_at}-d-${i}`}>
            <circle cx={xFor(i)} cy={yFor(a.leg1_expected_delay_minutes)} r="4" fill="#b42318" />
            <circle cx={xFor(i)} cy={yFor(a.leg2_expected_delay_minutes)} r="3.5" fill="#146c43" />
            <text x={xFor(i)} y={height - 8} textAnchor="middle" fontSize="8.5" fill="#647280">
              {timeStr}
            </text>
          </g>
        );
      })}

      <text x={padL + 4} y={12} fontSize="9" fill="#b42318" fontWeight="700">
        — Train 1 delay (min)
      </text>
      <text x={padL + 135} y={12} fontSize="9" fill="#146c43" fontWeight="700">
        -- Train 2 delay (min)
      </text>
    </svg>
  );
}

export function WhatIfComparisonChart({
  baseline,
  simulated,
}: {
  baseline: RiskAssessment | null;
  simulated: RiskAssessment | null;
}) {
  if (!baseline && !simulated) return null;

  const basePct = baseline ? Math.round(baseline.p_miss * 100) : 0;
  const simPct = simulated ? Math.round(simulated.p_miss * 100) : 0;
  const colorMap: Record<string, string> = {
    CALM: '#146c43',
    WATCH: '#a15c07',
    ACT: '#b42318',
    UNKNOWN: '#4b5563',
  };

  return (
    <svg
      viewBox="0 0 380 88"
      width="100%"
      height="88"
      role="img"
      aria-label="Baseline versus simulated miss risk percentage"
    >
      {baseline && (
        <g>
          <text x="0" y="20" fontSize="11" fill="#43505e" fontWeight="600">
            Baseline ({baseline.state})
          </text>
          <rect x="135" y="10" width="195" height="12" rx="3" fill="#eeede6" />
          <rect
            x="135"
            y="10"
            width={Math.max(4, (basePct / 100) * 195)}
            height="12"
            rx="3"
            fill={colorMap[baseline.state] || '#141c24'}
          />
          <text x="340" y="20" fontSize="11" fontWeight="700" fill="#141c24">
            {basePct}%
          </text>
        </g>
      )}
      {simulated && (
        <g>
          <text x="0" y="58" fontSize="11" fill="#141c24" fontWeight="700">
            Simulated ({simulated.state})
          </text>
          <rect x="135" y="48" width="195" height="12" rx="3" fill="#eeede6" />
          <rect
            x="135"
            y="48"
            width={Math.max(4, (simPct / 100) * 195)}
            height="12"
            rx="3"
            fill={colorMap[simulated.state] || '#1d3e5e'}
          />
          <text x="340" y="58" fontSize="11" fontWeight="700" fill="#141c24">
            {simPct}%
          </text>
        </g>
      )}
    </svg>
  );
}

export function JourneyProgressBar({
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
  const transferEnd = new Date(expArr1.getTime() + assessment.transfer.mode_minutes * 60000);
  const cutoffTime = new Date(expDep2.getTime() - journey.boarding_cutoff_minutes * 60000);

  const fmt = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const marginColor =
    assessment.margin_p50_minutes >= 8
      ? '#146c43'
      : assessment.margin_p50_minutes >= 0
      ? '#a15c07'
      : '#b42318';

  const bufferUsedPct = Math.min(
    100,
    Math.max(
      10,
      Math.round(
        ((assessment.leg1_expected_delay_minutes + assessment.transfer.mode_minutes) /
          Math.max(1, assessment.scheduled_buffer_minutes + assessment.leg2_expected_delay_minutes)) *
          100
      )
    )
  );

  return (
    <div style={{ marginTop: 12 }}>
      <div className="header-row" style={{ fontSize: '0.82rem', marginBottom: 6 }}>
        <span>
          <strong>{journey.leg1.origin_station}</strong> →{' '}
          <strong>{journey.junction_station}</strong> (Exp. Arr {fmt(expArr1)})
        </span>
        <span>
          Transfer +{assessment.transfer.mode_minutes.toFixed(0)}m (Ready {fmt(transferEnd)})
        </span>
        <span>
          <strong>{journey.leg2.train_number}</strong> Cutoff {fmt(cutoffTime)} / Dep {fmt(expDep2)}
        </span>
      </div>
      <div className="bar-track" style={{ height: 10 }}>
        <div
          className="bar-fill"
          style={{ width: `${bufferUsedPct}%`, background: marginColor }}
        />
      </div>
    </div>
  );
}
