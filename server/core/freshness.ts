import type { FreshnessAssessment, FreshnessLabel, TrainObservation } from '../types.ts';

export const LIVE_MAX_AGE_MINUTES = 6.0;
export const STALE_MIN_AGE_MINUTES = 12.0;

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function assessFreshness(
  observation: TrainObservation | null,
  evaluatedAt: Date,
  liveMaxAge = LIVE_MAX_AGE_MINUTES,
  staleMinAge = STALE_MIN_AGE_MINUTES
): FreshnessAssessment {
  if (!observation) {
    return {
      label: 'Stale',
      age_minutes: 999.0,
      source: 'ESTIMATED_CORRIDOR',
      source_name: 'No observation received',
      is_simulated: false,
      is_stale: true,
      uncertainty_spread_minutes: 15.0,
    };
  }

  const obsTime = new Date(observation.observed_at);
  const ageMinutes = Math.max(0.0, (evaluatedAt.getTime() - obsTime.getTime()) / 60000.0);
  const isSimulated =
    observation.source === 'SIMULATION_REPLAY' || observation.source === 'WHAT_IF_SIMULATION';

  let label: FreshnessLabel;
  let isStale = false;
  if (ageMinutes >= staleMinAge) {
    label = 'Stale';
    isStale = true;
  } else if (observation.source === 'ESTIMATED_CORRIDOR' || ageMinutes > liveMaxAge) {
    label = 'Estimated';
    isStale = false;
  } else {
    label = 'Live';
    isStale = false;
  }

  const baseSigma = 2.5;
  let spread: number;
  if (ageMinutes <= liveMaxAge) {
    spread = baseSigma + 0.25 * ageMinutes;
  } else if (ageMinutes < staleMinAge) {
    spread = baseSigma + 0.25 * liveMaxAge + 0.5 * (ageMinutes - liveMaxAge);
  } else {
    spread =
      baseSigma +
      0.25 * liveMaxAge +
      0.5 * (staleMinAge - liveMaxAge) +
      0.55 * Math.min(ageMinutes - staleMinAge, 35.0);
  }

  return {
    label,
    age_minutes: roundTo(ageMinutes, 1),
    source: observation.source,
    source_name: observation.source_name,
    is_simulated: isSimulated,
    is_stale: isStale,
    uncertainty_spread_minutes: roundTo(spread, 2),
  };
}

export function formatSourceBadge(freshness: FreshnessAssessment): string {
  const ageText =
    freshness.age_minutes >= 900
      ? 'no update'
      : `updated ${Math.round(freshness.age_minutes)} min ago`;
  const prefix = freshness.is_simulated ? 'Simulation · ' : '';
  return `${prefix}${freshness.label} (${freshness.source_name}) · ${ageText}`;
}
