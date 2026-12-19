import type {
  AlertDecision,
  CorridorTrainObservation,
  EventBusEntry,
  Journey,
  RankedAlternative,
  RiskAssessment,
  RiskState,
  TrainObservation,
} from '../types.ts';
import { evaluateConnectionRisk } from '../core/riskEngine.ts';
import type { MemoryDhundhRuntime } from '../runtime/memoryRuntime.ts';

function formatAlertCopy(params: {
  journeyTitle: string;
  language: string;
  state: RiskState;
  pMiss: number;
  reason: string;
  topAlt: RankedAlternative | null;
  isSimulated: boolean;
  dataLabel: string;
}): { subject: string; body: string } {
  const { journeyTitle, language, state, pMiss, reason, topAlt, isSimulated, dataLabel } = params;
  const pct = Math.round(pMiss * 100);
  const simTag = isSimulated ? `[${dataLabel}] ` : '';

  if (language === 'hi') {
    const subject = `${simTag}RailMist ${state}: ${journeyTitle}`;
    const lines = [
      `${simTag}यात्रा '${journeyTitle}' — स्थिति: ${state} (छूटने की संभावना ${pct}%)`,
      `कारण: ${reason}`,
    ];
    if (topAlt) {
      lines.push(
        `सुझावित विकल्प: ${topAlt.train_number} ${topAlt.train_name} (पकड़ने की संभावना ${Math.round(topAlt.catch_probability * 100)}%, ${topAlt.platform_display})`
      );
    }
    return { subject, body: lines.join('\n') };
  }

  const subject = `${simTag}RailMist ${state}: ${journeyTitle} (${pct}% miss risk)`;
  const lines = [`${simTag}Journey '${journeyTitle}' — ${state} (${pct}% miss risk)`, `Why: ${reason}`];
  if (topAlt) {
    lines.push(
      `Recommended backup: ${topAlt.train_number} ${topAlt.train_name} (${Math.round(topAlt.catch_probability * 100)}% catch probability, ${topAlt.platform_display})`
    );
  }
  return { subject, body: lines.join('\n') };
}

export function handleNotifier(runtime: MemoryDhundhRuntime, eventEnvelope: EventBusEntry) {
  const detail = eventEnvelope.detail || {};
  const journeyId = String(detail.journey_id || '');
  const alertDecision = detail.alert_decision as AlertDecision | undefined;

  if (!alertDecision || !alertDecision.should_notify) {
    return {
      journey_id: journeyId,
      dispatched: false,
      reason: alertDecision?.reason || 'Policy gated off notification.',
    };
  }

  const journey = runtime.getJourney(journeyId);
  if (!journey) {
    return { journey_id: journeyId, dispatched: false, reason: 'Journey not found.' };
  }

  const newState = detail.state as RiskState;
  const pMiss = Number(detail.p_miss);
  const dedupKey = String(alertDecision.dedup_key);
  const alertAt = detail.evaluated_at ? String(detail.evaluated_at) : new Date().toISOString();

  const currentRecord = runtime.getAlertState(journeyId);
  const expectedVersion = currentRecord ? currentRecord.version : 0;

  const acquired = runtime.conditionalPutAlertState({
    journeyId,
    expectedVersion,
    newState,
    pMiss,
    dedupKey,
    alertAt,
  });

  if (!acquired) {
    runtime.recordMetric('DuplicateAlertsSuppressed', 1.0, { JourneyId: journeyId });
    return {
      journey_id: journeyId,
      dispatched: false,
      reason: 'Conditional write rejected duplicate or concurrent alert.',
      dedup_key: dedupKey,
    };
  }

  const channels: string[] = [];
  if (journey.traveller.sns_push_enabled) channels.push('push');
  if (journey.traveller.sns_sms) channels.push(`sms:${journey.traveller.sns_sms}`);
  if (journey.traveller.sns_email) channels.push(`email:${journey.traveller.sns_email}`);
  if (!channels.length) channels.push('push');

  const isSimulated = Boolean(detail.is_simulated);
  const dataLabel = String(detail.data_label || 'Live Feed');
  const topAlt = (detail.top_alternative as RankedAlternative | null) || null;

  const { subject, body } = formatAlertCopy({
    journeyTitle: journey.title,
    language: journey.traveller.language,
    state: newState,
    pMiss,
    reason: alertDecision.reason,
    topAlt,
    isSimulated,
    dataLabel,
  });

  const snsResult = runtime.publishSnsAlert({
    journeyId,
    subject,
    message: body,
    channels,
    metadata: {
      state: newState,
      p_miss: pMiss,
      dedup_key: dedupKey,
      tone: alertDecision.tone,
      is_simulated: isSimulated,
      data_label: dataLabel,
      evaluated_at: alertAt,
    },
  });

  runtime.recordMetric('AlertsDispatched', 1.0, { JourneyId: journeyId, State: newState });
  return {
    journey_id: journeyId,
    dispatched: true,
    notification: snsResult,
  };
}

export function handleRiskEvaluation(
  runtime: MemoryDhundhRuntime,
  event: {
    journey_id: string;
    evaluated_at?: string;
    now_epoch?: number;
    force_platform_alert?: boolean;
  }
): RiskAssessment {
  const journeyId = event.journey_id;
  const journey = runtime.getJourney(journeyId);
  if (!journey) {
    throw new Error(`Journey '${journeyId}' not found`);
  }

  const evaluatedAt = event.evaluated_at ? new Date(event.evaluated_at) : new Date();
  const nowEpoch = event.now_epoch || Math.floor(evaluatedAt.getTime() / 1000);

  const leg1Obs = runtime.getLatestObservation(journeyId, 'leg1', nowEpoch);
  const leg2Obs = runtime.getLatestObservation(journeyId, 'leg2', nowEpoch);
  const corridorObs = runtime.getCorridorObservations(journey.corridor_id, nowEpoch);
  const candidates = runtime.getCandidates(journeyId);
  const alertRec = runtime.getAlertState(journeyId);

  const prevSnapshot = alertRec
    ? {
        last_state: alertRec.last_state,
        last_alerted_p_miss: alertRec.last_alerted_p_miss,
        last_dedup_key: alertRec.last_dedup_key,
        last_alert_at: alertRec.last_alert_at,
      }
    : null;

  const assessment = evaluateConnectionRisk({
    journey,
    evaluatedAt,
    leg1Observation: leg1Obs,
    leg2Observation: leg2Obs,
    corridorObservations: corridorObs,
    candidates,
    previousAlert: prevSnapshot,
    forcePlatformAlert: Boolean(event.force_platform_alert),
  });

  runtime.saveLatestAssessment(journeyId, assessment);
  runtime.recordMetric('ConnectionMissProbability', assessment.p_miss, {
    JourneyId: journeyId,
    State: assessment.state,
  });

  const prevState = alertRec ? alertRec.last_state : null;
  const stateChanged = prevState !== assessment.state;
  if (assessment.alert_decision.should_notify || stateChanged) {
    runtime.publishEvent('dhundh.risk_engine', 'risk.changed', {
      journey_id: journeyId,
      evaluated_at: evaluatedAt.toISOString(),
      previous_state: prevState,
      state: assessment.state,
      p_miss: assessment.p_miss,
      headline: assessment.headline,
      is_simulated: assessment.is_simulated,
      data_label: assessment.data_label,
      alert_decision: assessment.alert_decision,
      top_alternative: assessment.alternatives.length ? assessment.alternatives[0] : null,
      why_factors: assessment.why_factors,
    });
  }

  return assessment;
}

export function handleIngest(
  runtime: MemoryDhundhRuntime,
  payload: Record<string, unknown>,
  triggerRiskCheck = true
) {
  const journeyId = String(payload.journey_id || '');
  let journey = runtime.getJourney(journeyId);
  if (!journey) {
    const err = new Error(`Journey '${journeyId}' not found`) as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const evaluatedAt = payload.evaluated_at ? new Date(String(payload.evaluated_at)) : new Date();
  const nowEpoch = Math.floor(evaluatedAt.getTime() / 1000);

  const ingestedItems: string[] = [];
  let forcePlatformAlert = Boolean(payload.force_platform_alert);

  if (payload.leg1_observation) {
    const raw = payload.leg1_observation as TrainObservation;
    const obs1: TrainObservation = {
      train_number: raw.train_number,
      observed_at: raw.observed_at,
      delay_minutes: Number(raw.delay_minutes),
      source: raw.source || 'SIMULATION_REPLAY',
      source_name: raw.source_name || 'Simulation Feed',
      platform: raw.platform ?? null,
      platform_verified: Boolean(raw.platform_verified),
      note: raw.note || '',
    };
    runtime.putObservation(journeyId, 'leg1', obs1);
    ingestedItems.push(`leg1:${obs1.train_number}(+${obs1.delay_minutes}m)`);
  }

  if (payload.leg2_observation) {
    const raw = payload.leg2_observation as TrainObservation;
    const obs2: TrainObservation = {
      train_number: raw.train_number,
      observed_at: raw.observed_at,
      delay_minutes: Number(raw.delay_minutes),
      source: raw.source || 'SIMULATION_REPLAY',
      source_name: raw.source_name || 'Simulation Feed',
      platform: raw.platform ?? null,
      platform_verified: Boolean(raw.platform_verified),
      note: raw.note || '',
    };
    runtime.putObservation(journeyId, 'leg2', obs2);
    ingestedItems.push(`leg2:${obs2.train_number}(+${obs2.delay_minutes}m)`);
  }

  const corridorRawList = (payload.corridor_observations as CorridorTrainObservation[]) || [];
  for (const rawCorr of corridorRawList) {
    const corr: CorridorTrainObservation = {
      train_number: rawCorr.train_number,
      train_name: rawCorr.train_name,
      corridor_id: rawCorr.corridor_id,
      delay_minutes: Number(rawCorr.delay_minutes),
      observed_at: rawCorr.observed_at,
      source: rawCorr.source || 'SIMULATION_REPLAY',
      distance_ahead_km: Number(rawCorr.distance_ahead_km ?? 40.0),
    };
    runtime.putCorridorObservation(journey.corridor_id, corr);
    ingestedItems.push(`corridor:${corr.train_number}(+${corr.delay_minutes}m)`);
  }

  const pfUpdate = payload.platform_update as
    | { leg?: string; platform?: string; verified?: boolean }
    | undefined;
  if (pfUpdate) {
    const leg = pfUpdate.leg || 'leg2';
    const newPf = pfUpdate.platform ?? null;
    const verified = pfUpdate.verified !== undefined ? Boolean(pfUpdate.verified) : true;
    let updatedJourney: Journey;
    if (leg === 'leg1') {
      if (journey.leg1.platform !== newPf) forcePlatformAlert = true;
      updatedJourney = {
        ...journey,
        leg1: { ...journey.leg1, platform: newPf, platform_verified: verified },
      };
    } else {
      if (journey.leg2.platform !== newPf) forcePlatformAlert = true;
      updatedJourney = {
        ...journey,
        leg2: { ...journey.leg2, platform: newPf, platform_verified: verified },
      };
    }
    journey = updatedJourney;
    runtime.saveJourney(journey);
    ingestedItems.push(`platform:${leg}->PF${newPf}(verified=${verified})`);
  }

  runtime.touchScheduleHeartbeat(journeyId, evaluatedAt);
  runtime.recordMetric('ObservationsIngested', Math.max(1, ingestedItems.length), {
    JourneyId: journeyId,
  });

  let assessment: RiskAssessment | null = null;
  if (triggerRiskCheck) {
    assessment = handleRiskEvaluation(runtime, {
      journey_id: journeyId,
      evaluated_at: evaluatedAt.toISOString(),
      now_epoch: nowEpoch,
      force_platform_alert: forcePlatformAlert,
    });
  }

  return {
    journey_id: journeyId,
    ingested: ingestedItems,
    evaluated_at: evaluatedAt.toISOString(),
    assessment,
  };
}

export function wireRuntimeHandlers(runtime: MemoryDhundhRuntime): MemoryDhundhRuntime {
  runtime.registerEventHandler('risk.changed', (env) => handleNotifier(runtime, env));
  return runtime;
}
