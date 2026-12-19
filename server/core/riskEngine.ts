import crypto from 'node:crypto';
import type {
  CandidateTrain,
  CorridorTrainObservation,
  FogSeverity,
  FreshnessAssessment,
  Journey,
  PreviousAlertSnapshot,
  RiskAssessment,
  RiskState,
  TrainObservation,
} from '../types.ts';
import { classifyRiskState, evaluateAlertPolicy } from './alertPolicy.ts';
import { rankAlternativeTrains } from './alternatives.ts';
import { analyseFogCorridor, applyFogOverride } from './fog.ts';
import { assessFreshness, formatSourceBadge } from './freshness.ts';
import { estimateTransferTime } from './transfer.ts';

export const MONTE_CARLO_SAMPLES = 2000;

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function createSeededRng(payload: string): () => number {
  const hash = crypto.createHash('sha256').update(payload).digest();
  let state = hash.readUInt32BE(0) ^ hash.readUInt32BE(4);
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleGaussian(rng: () => number, mean: number, sigma: number): number {
  let u1 = rng();
  while (u1 <= 1e-12) u1 = rng();
  const u2 = rng();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return mean + z * sigma;
}

function sampleTriangular(rng: () => number, low: number, high: number, mode: number): number {
  if (high <= low) return low;
  const u = rng();
  const c = (mode - low) / (high - low);
  if (u <= c) {
    return low + Math.sqrt(u * (high - low) * (mode - low));
  }
  return high - Math.sqrt((1.0 - u) * (high - low) * (high - mode));
}

function percentile(sortedValues: number[], pct: number): number {
  if (!sortedValues.length) return 0.0;
  const idx = (sortedValues.length - 1) * pct;
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, sortedValues.length - 1);
  const frac = idx - lo;
  return sortedValues[lo] * (1.0 - frac) + sortedValues[hi] * frac;
}

function formatClockHHMM(date: Date): string {
  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

function buildHeadline(
  state: RiskState,
  pMiss: number,
  backupTrain: string | null,
  backupDepIso: string | null
): string {
  const pct = Math.round(pMiss * 100);
  if (state === 'CALM') {
    return `CALM · ${pct}% miss risk — connection looks safe`;
  }
  if (state === 'WATCH') {
    return `WATCH · ${pct}% risk of missing — stay alert`;
  }
  if (state === 'ACT') {
    if (backupTrain && backupDepIso) {
      return `ACT · ${pct}% miss risk — take ${backupTrain} (${formatClockHHMM(new Date(backupDepIso))})`;
    }
    return `ACT · ${pct}% miss risk — prepare backup connection`;
  }
  if (pMiss >= 0.45) {
    return `UNKNOWN · Est. ${pct}% miss risk on stale feed — do not assume safe; backup ready`;
  }
  return 'UNKNOWN · Feed too old to call safe — backup ready';
}

function buildWhyFactors(params: {
  leg1Observation: TrainObservation | null;
  leg1Freshness: FreshnessAssessment;
  leg2Observation: TrainObservation | null;
  leg1ExpectedDelay: number;
  fogDriftMinutes: number;
  transferMin: number;
  transferMax: number;
  transferFactors: string[];
  fogFactors: string[];
  savedByLeg2Pct: number;
  state: RiskState;
  pMiss: number;
}): string[] {
  const {
    leg1Observation,
    leg1Freshness,
    leg2Observation,
    leg1ExpectedDelay,
    fogDriftMinutes,
    transferMin,
    transferMax,
    transferFactors,
    fogFactors,
    savedByLeg2Pct,
    state,
    pMiss,
  } = params;

  const factors: string[] = [formatSourceBadge(leg1Freshness)];

  if (leg1Observation) {
    const base = leg1Observation.delay_minutes;
    if (fogDriftMinutes >= 1.0) {
      factors.push(
        `Leg 1 last reported +${Math.round(base)} min late; fog & feed age add +${fogDriftMinutes.toFixed(1)} min drift (expected +${Math.round(leg1ExpectedDelay)} min)`
      );
    } else {
      factors.push(`Leg 1 running +${Math.round(base)} min late`);
    }
  } else {
    factors.push('No Leg 1 delay update received yet — status cannot be assumed safe');
  }

  if (leg2Observation && leg2Observation.delay_minutes >= 2.0) {
    factors.push(
      `Leg 2 is also +${Math.round(leg2Observation.delay_minutes)} min late (saves connection in ${Math.round(savedByLeg2Pct)}% of trials)`
    );
  } else if (savedByLeg2Pct >= 5.0) {
    factors.push(
      `Possible Leg 2 departure delay cushions ${Math.round(savedByLeg2Pct)}% of simulated trials`
    );
  }

  factors.push(`Transfer walk estimated at ${Math.round(transferMin)}–${Math.round(transferMax)} min`);
  for (const tf of transferFactors.slice(0, 2)) {
    factors.push(tf);
  }
  for (const ff of fogFactors) {
    factors.push(ff);
  }

  if (state === 'UNKNOWN') {
    if (pMiss >= 0.45) {
      factors.push(
        `Feed is stale, and estimated risk is already elevated (~${Math.round(pMiss * 100)}% miss chance) — treat as urgent and keep backup ready`
      );
    } else {
      factors.push(
        'Data is stale — RailMist refuses to call this connection safe; backup pre-loaded'
      );
    }
  }

  return factors;
}

export function evaluateConnectionRisk(params: {
  journey: Journey;
  evaluatedAt: Date;
  leg1Observation: TrainObservation | null;
  leg2Observation?: TrainObservation | null;
  corridorObservations?: CorridorTrainObservation[];
  candidates?: CandidateTrain[];
  previousAlert?: PreviousAlertSnapshot | null;
  extraTransferMinutes?: number;
  leg1PlatformOverride?: string | null;
  leg1PlatformVerifiedOverride?: boolean | null;
  leg2PlatformOverride?: string | null;
  leg2PlatformVerifiedOverride?: boolean | null;
  fogSeverityOverride?: FogSeverity | null;
  forcePlatformAlert?: boolean;
  sampleCount?: number;
  seed?: string | null;
}): RiskAssessment {
  const {
    journey,
    evaluatedAt,
    leg1Observation,
    leg2Observation = null,
    corridorObservations = [],
    candidates = [],
    previousAlert = null,
    extraTransferMinutes = 0.0,
    leg1PlatformOverride = null,
    leg1PlatformVerifiedOverride = null,
    leg2PlatformOverride = null,
    leg2PlatformVerifiedOverride = null,
    fogSeverityOverride = null,
    forcePlatformAlert = false,
    sampleCount = MONTE_CARLO_SAMPLES,
    seed = null,
  } = params;

  const leg1Freshness = assessFreshness(leg1Observation, evaluatedAt);
  const leg2Freshness = leg2Observation ? assessFreshness(leg2Observation, evaluatedAt) : null;

  const fog = fogSeverityOverride
    ? applyFogOverride(journey.corridor_id, fogSeverityOverride, leg1Freshness.age_minutes)
    : analyseFogCorridor(journey.corridor_id, corridorObservations, leg1Freshness.age_minutes);

  const effLeg1Pf =
    leg1PlatformOverride !== null && leg1PlatformOverride !== undefined
      ? leg1PlatformOverride
      : leg1Observation && leg1Observation.platform
        ? leg1Observation.platform
        : journey.leg1.platform;

  const effLeg1PfVerified =
    leg1PlatformVerifiedOverride !== null && leg1PlatformVerifiedOverride !== undefined
      ? leg1PlatformVerifiedOverride
      : leg1Observation && leg1Observation.platform !== null && leg1Observation.platform !== undefined
        ? leg1Observation.platform_verified
        : journey.leg1.platform_verified;

  const effLeg2Pf =
    leg2PlatformOverride !== null && leg2PlatformOverride !== undefined
      ? leg2PlatformOverride
      : leg2Observation && leg2Observation.platform
        ? leg2Observation.platform
        : journey.leg2.platform;

  const effLeg2PfVerified =
    leg2PlatformVerifiedOverride !== null && leg2PlatformVerifiedOverride !== undefined
      ? leg2PlatformVerifiedOverride
      : leg2Observation && leg2Observation.platform !== null && leg2Observation.platform !== undefined
        ? leg2Observation.platform_verified
        : journey.leg2.platform_verified;

  const transfer = estimateTransferTime(journey, {
    leg1PlatformOverride: effLeg1Pf,
    leg1PlatformVerifiedOverride: effLeg1PfVerified,
    leg2PlatformOverride: effLeg2Pf,
    leg2PlatformVerifiedOverride: effLeg2PfVerified,
    extraTransferMinutes,
  });

  const leg1SchedArrMs = new Date(journey.leg1.scheduled_arrival).getTime();
  const leg2SchedDepMs = new Date(journey.leg2.scheduled_departure).getTime();
  const scheduledBufferMinutes = (leg2SchedDepMs - leg1SchedArrMs) / 60000.0;

  const baseLeg1Delay = leg1Observation ? Math.max(0.0, leg1Observation.delay_minutes) : 0.0;
  const agingForDrift = Math.max(0.0, Math.min(leg1Freshness.age_minutes - 3.0, 45.0));
  const fogDriftMinutes = leg1Observation
    ? fog.drift_per_minute * agingForDrift
    : fog.mean_corridor_delay_minutes * 0.4;
  const leg1ExpectedDelay = roundTo(baseLeg1Delay + fogDriftMinutes, 2);
  const leg1Sigma = Math.max(2.0, leg1Freshness.uncertainty_spread_minutes * fog.uncertainty_multiplier);

  let leg2ExpectedDelay = 0.0;
  let leg2Sigma = 2.5 * fog.uncertainty_multiplier;
  if (leg2Observation && leg2Freshness) {
    leg2ExpectedDelay = Math.max(0.0, leg2Observation.delay_minutes);
    leg2Sigma = Math.max(
      2.0,
      leg2Freshness.uncertainty_spread_minutes * (1.0 + 0.25 * (fog.uncertainty_multiplier - 1.0))
    );
  }

  const seedPayload =
    seed ||
    `${journey.journey_id}|${evaluatedAt.toISOString()}|${leg1ExpectedDelay.toFixed(2)}|${leg2ExpectedDelay.toFixed(2)}|${leg1Freshness.age_minutes.toFixed(2)}|${extraTransferMinutes.toFixed(2)}`;
  const rng = createSeededRng(seedPayload);

  const leg1ArrivalSamples: number[] = [];
  const margins: number[] = [];
  let misses = 0;
  let savedByLeg2 = 0;
  const cutoff = journey.boarding_cutoff_minutes;

  for (let i = 0; i < sampleCount; i++) {
    const a1Delay = Math.max(0.0, sampleGaussian(rng, leg1ExpectedDelay, leg1Sigma));
    const tWalk = sampleTriangular(rng, transfer.min_minutes, transfer.max_minutes, transfer.mode_minutes);
    const d2Delay = Math.max(0.0, sampleGaussian(rng, leg2ExpectedDelay, leg2Sigma));

    const marginWithoutLeg2Delay = scheduledBufferMinutes - cutoff - (a1Delay + tWalk);
    const margin = scheduledBufferMinutes + d2Delay - cutoff - (a1Delay + tWalk);

    leg1ArrivalSamples.push(a1Delay);
    margins.push(margin);

    if (margin < 0.0) {
      misses += 1;
    } else if (marginWithoutLeg2Delay < 0.0 && margin >= 0.0) {
      savedByLeg2 += 1;
    }
  }

  const pMiss = roundTo(misses / sampleCount, 4);
  const savedByLeg2Pct = roundTo((savedByLeg2 / sampleCount) * 100.0, 1);

  const sortedMargins = [...margins].sort((a, b) => a - b);
  const marginP10 = roundTo(percentile(sortedMargins, 0.1), 1);
  const marginP50 = roundTo(percentile(sortedMargins, 0.5), 1);
  const marginP90 = roundTo(percentile(sortedMargins, 0.9), 1);
  const expectedMargin = roundTo(margins.reduce((a, b) => a + b, 0) / sampleCount, 1);

  const alternatives = rankAlternativeTrains({
    journey,
    candidates,
    leg1ArrivalSamples,
    leg1ExpectedArrivalMinutes: leg1ExpectedDelay,
    extraTransferMinutes,
    leg1PlatformOverride: effLeg1Pf,
    leg1PlatformVerifiedOverride: effLeg1PfVerified,
  });

  const bestBackup = alternatives.find((alt) => alt.catch_probability >= 0.5) || null;
  let leadTimeMinutes: number;
  if (bestBackup) {
    leadTimeMinutes = Math.max(
      0.0,
      (new Date(bestBackup.expected_departure).getTime() - evaluatedAt.getTime()) / 60000.0 -
        journey.boarding_cutoff_minutes
    );
  } else {
    const expectedLeg2DepMs = leg2SchedDepMs + leg2ExpectedDelay * 60000.0;
    leadTimeMinutes = Math.max(
      0.0,
      (expectedLeg2DepMs - evaluatedAt.getTime()) / 60000.0 - journey.boarding_cutoff_minutes
    );
  }

  const hasActionLeadTime = leadTimeMinutes >= 5.0;

  const state = classifyRiskState(
    pMiss,
    leg1Freshness,
    fog.severity,
    journey.traveller,
    hasActionLeadTime
  );

  const alertDecision = evaluateAlertPolicy({
    journeyId: journey.journey_id,
    state,
    pMiss,
    traveller: journey.traveller,
    leadTimeMinutes,
    previous: previousAlert,
    forcePlatformAlert,
    recommendedBackupTrain: bestBackup ? bestBackup.train_number : null,
    hasLeg1Observation: leg1Observation !== null,
  });

  const isSimulated = Boolean(
    leg1Freshness.is_simulated || (leg2Freshness && leg2Freshness.is_simulated) || fog.is_simulated
  );
  let dataLabel = 'Live Feed';
  if (leg1Freshness.source === 'WHAT_IF_SIMULATION') {
    dataLabel = 'What-If Simulation';
  } else if (isSimulated) {
    dataLabel = 'Simulation · Replay';
  } else if (leg1Freshness.is_stale) {
    dataLabel = 'Stale Feed';
  }

  const whyFactors = buildWhyFactors({
    leg1Observation,
    leg1Freshness,
    leg2Observation,
    leg1ExpectedDelay,
    fogDriftMinutes,
    transferMin: transfer.min_minutes,
    transferMax: transfer.max_minutes,
    transferFactors: transfer.factors,
    fogFactors: fog.factors,
    savedByLeg2Pct,
    state,
    pMiss,
  });

  const headline = buildHeadline(
    state,
    pMiss,
    bestBackup ? bestBackup.train_number : null,
    bestBackup ? bestBackup.expected_departure : null
  );

  return {
    journey_id: journey.journey_id,
    evaluated_at: evaluatedAt.toISOString(),
    state,
    p_miss: pMiss,
    sample_count: sampleCount,
    scheduled_buffer_minutes: roundTo(scheduledBufferMinutes, 1),
    expected_margin_minutes: expectedMargin,
    margin_p10_minutes: marginP10,
    margin_p50_minutes: marginP50,
    margin_p90_minutes: marginP90,
    saved_by_leg2_delay_pct: savedByLeg2Pct,
    leg1_expected_delay_minutes: leg1ExpectedDelay,
    leg2_expected_delay_minutes: roundTo(leg2ExpectedDelay, 2),
    leg1_freshness: leg1Freshness,
    leg2_freshness: leg2Freshness,
    transfer,
    fog,
    alert_decision: alertDecision,
    alternatives,
    why_factors: whyFactors,
    headline,
    is_simulated: isSimulated,
    data_label: dataLabel,
  };
}

export function runWhatIfSimulation(params: {
  journey: Journey;
  evaluatedAt: Date;
  leg1DelayMinutes: number;
  leg2DelayMinutes?: number;
  transferAdjustmentMinutes?: number;
  observationAgeMinutes?: number;
  corridorObservations?: CorridorTrainObservation[];
  candidates?: CandidateTrain[];
  leg1PlatformOverride?: string | null;
  leg1PlatformVerifiedOverride?: boolean | null;
  leg2PlatformOverride?: string | null;
  leg2PlatformVerifiedOverride?: boolean | null;
  fogSeverityOverride?: FogSeverity | null;
}): RiskAssessment {
  const {
    journey,
    evaluatedAt,
    leg1DelayMinutes,
    leg2DelayMinutes = 0.0,
    transferAdjustmentMinutes = 0.0,
    observationAgeMinutes = 2.0,
    corridorObservations = [],
    candidates = [],
    leg1PlatformOverride = null,
    leg1PlatformVerifiedOverride = null,
    leg2PlatformOverride = null,
    leg2PlatformVerifiedOverride = null,
    fogSeverityOverride = null,
  } = params;

  const obsTime = new Date(evaluatedAt.getTime() - Math.max(0.0, observationAgeMinutes) * 60000.0);

  const simLeg1: TrainObservation = {
    train_number: journey.leg1.train_number,
    observed_at: obsTime.toISOString(),
    delay_minutes: Math.max(0.0, leg1DelayMinutes),
    source: 'WHAT_IF_SIMULATION',
    source_name: 'What-If Simulator',
    platform: leg1PlatformOverride || journey.leg1.platform,
    platform_verified:
      leg1PlatformVerifiedOverride !== null && leg1PlatformVerifiedOverride !== undefined
        ? leg1PlatformVerifiedOverride
        : journey.leg1.platform_verified,
    note: '',
  };

  const simLeg2: TrainObservation = {
    train_number: journey.leg2.train_number,
    observed_at: new Date(evaluatedAt.getTime() - 60000.0).toISOString(),
    delay_minutes: Math.max(0.0, leg2DelayMinutes),
    source: 'WHAT_IF_SIMULATION',
    source_name: 'What-If Simulator',
    platform: leg2PlatformOverride || journey.leg2.platform,
    platform_verified:
      leg2PlatformVerifiedOverride !== null && leg2PlatformVerifiedOverride !== undefined
        ? leg2PlatformVerifiedOverride
        : journey.leg2.platform_verified,
    note: '',
  };

  return evaluateConnectionRisk({
    journey,
    evaluatedAt,
    leg1Observation: simLeg1,
    leg2Observation: simLeg2,
    corridorObservations,
    candidates,
    extraTransferMinutes: transferAdjustmentMinutes,
    leg1PlatformOverride,
    leg1PlatformVerifiedOverride,
    leg2PlatformOverride,
    leg2PlatformVerifiedOverride,
    fogSeverityOverride,
  });
}
