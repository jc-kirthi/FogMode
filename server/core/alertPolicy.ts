import type {
  AlertDecision,
  FogSeverity,
  FreshnessAssessment,
  PreviousAlertSnapshot,
  RiskState,
  TravellerProfile,
} from '../types.ts';

export const CALM_MAX_P_MISS = 0.15;
export const STANDARD_ACT_MIN_P_MISS = 0.50;
export const ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS = 0.42;
export const STALE_CORRIDOR_ACT_MIN_P_MISS = 0.65;
export const HYSTERESIS_JUMP_THRESHOLD = 0.15;
export const MIN_ACTION_LEAD_TIME_MINUTES = 5.0;

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function costParameters(traveller: TravellerProfile): [number, number] {
  let missCost = 100.0;
  if (traveller.elderly) missCost += 35.0;
  if (traveller.wheelchair) missCost += 40.0;
  if (traveller.heavy_luggage || traveller.luggage_count > 0) missCost += 15.0;

  let falseAlarmCost = 32.0;
  if (traveller.alert_tone === 'early') falseAlarmCost = 24.0;
  else if (traveller.alert_tone === 'gentle') falseAlarmCost = 42.0;
  return [missCost, falseAlarmCost];
}

export function resolveActThreshold(traveller: TravellerProfile): [number, string] {
  if (traveller.custom_act_threshold !== null && traveller.custom_act_threshold !== undefined) {
    const clamped = roundTo(Math.min(Math.max(traveller.custom_act_threshold, 0.25), 0.7), 2);
    return [
      clamped,
      `Custom personalised ACT threshold (>${Math.round(clamped * 100)}% vs standard 50% PPT default)`,
    ];
  }

  if (
    traveller.early_threshold_enabled &&
    (traveller.elderly || traveller.wheelchair || traveller.alert_tone === 'early')
  ) {
    const reasons: string[] = [];
    if (traveller.elderly) reasons.push('elderly passenger');
    if (traveller.wheelchair) reasons.push('wheelchair assistance');
    if (traveller.alert_tone === 'early') reasons.push('early alert tone');
    return [
      ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS,
      `Personalised early ACT threshold (>${Math.round(ELDER_OR_WHEELCHAIR_ACT_MIN_P_MISS * 100)}% vs 50% PPT default) for ${reasons.join(', ')}`,
    ];
  }

  return [
    STANDARD_ACT_MIN_P_MISS,
    'Standard PPT thresholds (CALM <15%, WATCH 15–50%, ACT >50%)',
  ];
}

export function classifyRiskState(
  pMiss: number,
  leg1Freshness: FreshnessAssessment,
  fogSeverity: FogSeverity,
  traveller: TravellerProfile,
  hasActionLeadTime: boolean
): RiskState {
  if (leg1Freshness.is_stale) {
    if (
      pMiss >= STALE_CORRIDOR_ACT_MIN_P_MISS &&
      (hasActionLeadTime || fogSeverity === 'SEVERE_FOG' || pMiss >= 0.7)
    ) {
      return 'ACT';
    }
    return 'UNKNOWN';
  }

  const [actThreshold] = resolveActThreshold(traveller);
  if (pMiss > actThreshold) return 'ACT';
  if (pMiss >= CALM_MAX_P_MISS) return 'WATCH';
  return 'CALM';
}

export function evaluateAlertPolicy(params: {
  journeyId: string;
  state: RiskState;
  pMiss: number;
  traveller: TravellerProfile;
  leadTimeMinutes: number;
  previous?: PreviousAlertSnapshot | null;
  forcePlatformAlert?: boolean;
  recommendedBackupTrain?: string | null;
  hasLeg1Observation?: boolean;
}): AlertDecision {
  const {
    journeyId,
    state,
    pMiss,
    traveller,
    leadTimeMinutes,
    previous,
    forcePlatformAlert = false,
    recommendedBackupTrain = null,
    hasLeg1Observation = true,
  } = params;

  const [missCost, falseAlarmCost] = costParameters(traveller);
  const expectedMissCost = roundTo(pMiss * missCost, 2);
  const costRatio = roundTo(expectedMissCost / falseAlarmCost, 2);
  const hasActionLeadTime = leadTimeMinutes >= MIN_ACTION_LEAD_TIME_MINUTES;

  const tone =
    traveller.early_threshold_enabled && (traveller.elderly || traveller.wheelchair)
      ? 'supportive_early'
      : traveller.alert_tone;
  const [actThresholdUsed, thresholdExplanation] = resolveActThreshold(traveller);

  const prev: PreviousAlertSnapshot = previous || {
    last_state: null,
    last_alerted_p_miss: null,
    last_dedup_key: null,
    last_alert_at: null,
  };

  const dedupBucket = Math.round(pMiss * 20) * 5;
  const backupTag = recommendedBackupTrain || 'none';
  const dedupKey = `${journeyId}:${state}:${backupTag}:${dedupBucket}`;

  const decision = (shouldNotify: boolean, reason: string, key = dedupKey): AlertDecision => ({
    should_notify: shouldNotify,
    reason,
    state,
    expected_miss_cost: expectedMissCost,
    false_alarm_cost: falseAlarmCost,
    cost_ratio: costRatio,
    lead_time_minutes: roundTo(leadTimeMinutes, 1),
    has_action_lead_time: hasActionLeadTime,
    dedup_key: key,
    tone,
    act_threshold_used: actThresholdUsed,
    threshold_explanation: thresholdExplanation,
  });

  if (prev.last_dedup_key === dedupKey && !forcePlatformAlert) {
    return decision(false, 'Suppressed duplicate notification (matching alert fingerprint).');
  }

  const stateChanged = prev.last_state !== state;
  const pJump =
    prev.last_alerted_p_miss !== null && prev.last_alerted_p_miss !== undefined
      ? Math.abs(pMiss - prev.last_alerted_p_miss)
      : pMiss;
  const meaningfulJump = pJump >= HYSTERESIS_JUMP_THRESHOLD;

  if (state === 'CALM') {
    if (
      prev.last_state &&
      (prev.last_state === 'WATCH' || prev.last_state === 'ACT' || prev.last_state === 'UNKNOWN') &&
      prev.last_alerted_p_miss !== null
    ) {
      return decision(true, `Connection recovered from ${prev.last_state} to CALM.`);
    }
    return decision(false, 'Connection is CALM (<15% risk); no alert needed.');
  }

  if (forcePlatformAlert && (state === 'WATCH' || state === 'ACT' || state === 'UNKNOWN')) {
    return decision(
      true,
      'Platform change created a significant connection risk shift.',
      `${dedupKey}:pf`
    );
  }

  if (state === 'UNKNOWN') {
    if (!hasLeg1Observation && prev.last_state === null) {
      return decision(
        false,
        'Awaiting initial Leg 1 observation — status shown as UNKNOWN until first update arrives.'
      );
    }
    if (stateChanged) {
      return decision(
        true,
        'Feed went stale; alerting traveller that status is UNKNOWN and pre-loading backup.'
      );
    }
    return decision(false, 'Already in UNKNOWN state; suppressing repeat stale alert.');
  }

  const costBeatsFalseAlarm = expectedMissCost > falseAlarmCost;

  if (state === 'ACT') {
    if (stateChanged || meaningfulJump) {
      if (!hasActionLeadTime && prev.last_state === 'ACT') {
        return decision(
          false,
          'Already in ACT with insufficient remaining lead time to re-alert.'
        );
      }
      const reason = stateChanged
        ? `State changed to ACT (${Math.round(pMiss * 100)}% miss risk; expected miss cost ${Math.round(expectedMissCost)} > false alarm ${Math.round(falseAlarmCost)}).`
        : `Miss risk jumped by ${Math.round(pJump * 100)}% within ACT.`;
      return decision(true, reason);
    }
  }

  if (state === 'WATCH') {
    if ((stateChanged || meaningfulJump) && (costBeatsFalseAlarm || pMiss >= 0.25)) {
      const reason = stateChanged
        ? `State moved to WATCH (${Math.round(pMiss * 100)}% miss risk).`
        : `Miss risk jumped by ${Math.round(pJump * 100)}% within WATCH.`;
      return decision(true, reason);
    }
    return decision(
      false,
      'Hysteresis suppressed WATCH alert (no state change or <15-pt jump / below cost threshold).'
    );
  }

  return decision(false, 'Hysteresis suppressed duplicate or minor risk fluctuation.');
}
