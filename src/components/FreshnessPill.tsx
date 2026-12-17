import type { FreshnessAssessment } from '../api/types';

export function FreshnessPill({
  freshness,
  dataLabel,
}: {
  freshness: FreshnessAssessment | null | undefined;
  dataLabel?: string;
}) {
  if (!freshness) {
    return <span className="pill pill-stale">Stale · No observation</span>;
  }

  const labelClass =
    freshness.label === 'Live'
      ? 'pill-live'
      : freshness.label === 'Estimated'
      ? 'pill-estimated'
      : 'pill-stale';

  const ageText =
    freshness.age_minutes >= 900
      ? 'no update yet'
      : `${Math.round(freshness.age_minutes)} min ago`;

  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      {freshness.is_simulated && (
        <span className="pill pill-sim">{dataLabel || 'Simulation · Replay'}</span>
      )}
      <span className={`pill ${labelClass}`}>
        {freshness.label} · {freshness.source_name} · {ageText}
      </span>
    </span>
  );
}
