import type { FreshnessAssessment } from '../api/types';

export function FreshnessPill({
  freshness,
  dataLabel,
}: {
  freshness: FreshnessAssessment | null | undefined;
  dataLabel?: string;
}) {
  if (!freshness) {
    return (
      <span className="meta-line">
        <span className="meta-fresh-Stale">Stale</span>
        <span className="meta-sep" aria-hidden="true">·</span>
        <span>No train observation recorded</span>
      </span>
    );
  }

  const ageText =
    freshness.age_minutes >= 900
      ? 'No update yet'
      : `${Math.round(freshness.age_minutes)}m ago`;

  return (
    <span className="meta-line">
      {freshness.is_simulated && (
        <>
          <span className="meta-tag-sim">{dataLabel || 'Simulation · Replay'}</span>
          <span className="meta-sep" aria-hidden="true">·</span>
        </>
      )}
      <span className={`meta-fresh-${freshness.label}`}>{freshness.label}</span>
      <span className="meta-sep" aria-hidden="true">·</span>
      <span>{freshness.source_name}</span>
      <span className="meta-sep" aria-hidden="true">·</span>
      <span className="tabular">{ageText}</span>
    </span>
  );
}
