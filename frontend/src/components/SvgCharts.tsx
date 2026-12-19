import type { FogIntelligenceResponse, RiskAssessment } from '../api/types';

export function MarginPercentileChart({ assessment }: { assessment: RiskAssessment }) {
  const minVal = Math.min(-30, assessment.margin_p10_minutes - 5);
  const maxVal = Math.max(35, assessment.margin_p90_minutes + 5);
  const span = Math.max(1, maxVal - minVal);
  const toX = (val: number) => 20 + ((val - minVal) / span) * 320;

  const zeroX = toX(0);
  const p10X = toX(assessment.margin_p10_minutes);
  const p50X = toX(assessment.margin_p50_minutes);
  const p90X = toX(assessment.margin_p90_minutes);

  return (
    <svg
      viewBox="0 0 360 88"
      width="100%"
      height="88"
      role="img"
      aria-label="Monte Carlo connection margin percentiles p10 to p90"
    >
      <rect x="20" y="34" width="320" height="8" rx="4" fill="#e2e8f0" />
      <rect
        x={Math.min(p10X, p90X)}
        y="30"
        width={Math.max(4, Math.abs(p90X - p10X))}
        height="16"
        rx="6"
        fill="#94a3b8"
        opacity="0.45"
      />
      <line x1={zeroX} y1="16" x2={zeroX} y2="62" stroke="#b91c1c" strokeDasharray="3 3" strokeWidth="2" />
      <text x={zeroX} y="12" textAnchor="middle" fontSize="9.5" fill="#b91c1c" fontWeight="700">
        Cutoff (0m)
      </text>

      <circle cx={p10X} cy="38" r="4.5" fill="#475569" />
      <circle cx={p50X} cy="38" r="6" fill="#0f172a" />
      <circle cx={p90X} cy="38" r="4.5" fill="#0f766e" />

      <text x={p10X} y="75" textAnchor="middle" fontSize="9.5" fill="#475569">
        p10: {assessment.margin_p10_minutes}m
      </text>
      <text x={p50X} y="75" textAnchor="middle" fontSize="10" fill="#0f172a" fontWeight="700">
        p50: {assessment.margin_p50_minutes}m
      </text>
      <text x={p90X} y="75" textAnchor="middle" fontSize="9.5" fill="#0f766e">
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
  const height = 160;
  const padL = 38;
  const padR = 16;
  const padT = 16;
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
      <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="#cbd5e1" />
      <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="#cbd5e1" />

      <path d={spreadPath} fill="none" stroke="#5b21b6" strokeWidth="2.5" />
      <path d={riskPath} fill="none" stroke="#b45309" strokeWidth="2.5" strokeDasharray="4 3" />

      {curve.map((pt, i) => (
        <g key={pt.age_minutes}>
          <circle cx={xFor(i)} cy={ySpread(pt.uncertainty_spread_minutes)} r="4" fill="#5b21b6" />
          <circle cx={xFor(i)} cy={yRisk(pt.p_miss)} r="3.5" fill="#b45309" />
          <text
            x={xFor(i)}
            y={height - 10}
            textAnchor="middle"
            fontSize="9.5"
            fill="#475569"
          >
            {pt.age_minutes}m
          </text>
        </g>
      ))}

      <text x={padL + 4} y={12} fontSize="9.5" fill="#5b21b6" fontWeight="700">
        — Uncertainty spread (min)
      </text>
      <text x={padL + 165} y={12} fontSize="9.5" fill="#b45309" fontWeight="700">
        -- P(miss)
      </text>
    </svg>
  );
}
