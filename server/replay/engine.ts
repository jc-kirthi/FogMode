import { handleIngest } from '../lambdas/pipeline.ts';
import type { MemoryDhundhRuntime } from '../runtime/memoryRuntime.ts';
import type { RiskAssessment } from '../types.ts';
import { SCENARIOS } from './scenarios.ts';

export function startReplayScenario(
  runtime: MemoryDhundhRuntime,
  scenarioId = 'ananya_winter_fog',
  journeyId?: string
) {
  const builder = SCENARIOS[scenarioId];
  if (!builder) {
    const err = new Error(`Unknown replay scenario '${scenarioId}'`) as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const scenario = journeyId ? builder(journeyId) : builder();
  const jid = scenario.journey.journey_id;

  runtime.resetJourneyRuntimeState(jid, scenario.journey.corridor_id);
  runtime.saveJourney(scenario.journey);
  runtime.putCandidates(jid, scenario.candidates);
  runtime.createSchedule(jid, 60, 0);

  const firstResult = runReplayStep(runtime, scenarioId, jid, 0);
  return {
    scenario_id: scenarioId,
    journey_id: jid,
    title: scenario.title,
    subtitle: scenario.subtitle,
    total_steps: scenario.steps.length,
    is_simulated: true,
    initial_step: firstResult,
  };
}

export function runReplayStep(
  runtime: MemoryDhundhRuntime,
  scenarioId: string,
  journeyId: string,
  stepIndex: number
) {
  const builder = SCENARIOS[scenarioId];
  if (!builder) {
    const err = new Error(`Unknown replay scenario '${scenarioId}'`) as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const scenario = builder(journeyId);
  if (stepIndex < 0 || stepIndex >= scenario.steps.length) {
    const err = new Error(
      `step_index ${stepIndex} out of range (0..${scenario.steps.length - 1})`
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const step = scenario.steps[stepIndex];
  const result = handleIngest(runtime, step.ingest_payload, true);
  const notifications = runtime.listNotifications(journeyId);

  return {
    scenario_id: scenarioId,
    journey_id: journeyId,
    step_index: step.step_index,
    label: step.label,
    clock_label: step.clock_label,
    description: step.description,
    is_simulated: true,
    assessment: result.assessment as RiskAssessment,
    notifications_count: notifications.length,
  };
}

export function runFullReplay(
  runtime: MemoryDhundhRuntime,
  scenarioId = 'ananya_winter_fog',
  journeyId?: string
) {
  const builder = SCENARIOS[scenarioId];
  if (!builder) {
    const err = new Error(`Unknown replay scenario '${scenarioId}'`) as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const scenario = journeyId ? builder(journeyId) : builder();
  const jid = scenario.journey.journey_id;

  runtime.resetJourneyRuntimeState(jid, scenario.journey.corridor_id);
  runtime.saveJourney(scenario.journey);
  runtime.putCandidates(jid, scenario.candidates);
  runtime.createSchedule(jid, 60, 0);

  const timeline = [];
  let naiveAlerts = 0;
  let naiveBlindSpots = 0;

  for (const step of scenario.steps) {
    const stepRes = runReplayStep(runtime, scenarioId, jid, step.step_index);
    timeline.push(stepRes);

    const obs1 = step.ingest_payload.leg1_observation as { delay_minutes?: number } | undefined;
    const assessment = stepRes.assessment;
    const isStale = assessment.leg1_freshness.is_stale;
    if (obs1 && Number(obs1.delay_minutes) > 15.0) {
      naiveAlerts += 1;
    } else if (isStale && (assessment.state === 'UNKNOWN' || assessment.state === 'ACT')) {
      naiveBlindSpots += 1;
    }
  }

  const notifications = runtime.listNotifications(jid);
  const firstActionable = timeline.find(
    (t) => t.assessment.state === 'WATCH' || t.assessment.state === 'ACT'
  );
  const leg2DepMs = new Date(scenario.journey.leg2.scheduled_departure).getTime();
  const dhundhLeadMin = firstActionable
    ? Math.round(
        ((leg2DepMs -
          new Date(scenario.steps[firstActionable.step_index].evaluated_at).getTime()) /
          60000.0) *
          10
      ) / 10
    : 0.0;

  return {
    scenario_id: scenarioId,
    journey_id: jid,
    title: scenario.title,
    is_simulated: true,
    timeline,
    notifications,
    benchmark_comparison: {
      dhundh_notifications_sent: notifications.length,
      dhundh_first_warning_lead_minutes: dhundhLeadMin,
      naive_rule_description: 'Alert only if Leg 1 delay > 15 min',
      naive_alerts_triggered: naiveAlerts,
      naive_stale_blind_spots: naiveBlindSpots,
    },
  };
}
