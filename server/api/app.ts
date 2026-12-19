import crypto, { timingSafeEqual } from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { buildDecisionExplanation } from '../core/explanation.ts';
import { runWhatIfSimulation } from '../core/riskEngine.ts';
import { handleIngest, handleRiskEvaluation, wireRuntimeHandlers } from '../lambdas/pipeline.ts';
import { getProviderRegistrySummary } from '../providers/registry.ts';
import { runFullReplay, runReplayStep, startReplayScenario } from '../replay/engine.ts';
import { listScenariosMetadata } from '../replay/scenarios.ts';
import { MemoryDhundhRuntime } from '../runtime/memoryRuntime.ts';
import type { CandidateTrain, FogSeverity, Journey, StationLayout, TrainLeg, TravellerProfile } from '../types.ts';

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function toTraveller(raw: Partial<TravellerProfile> | undefined): TravellerProfile {
  return {
    elderly: Boolean(raw?.elderly ?? false),
    luggage_count: Number(raw?.luggage_count ?? 0),
    heavy_luggage: Boolean(raw?.heavy_luggage ?? false),
    wheelchair: Boolean(raw?.wheelchair ?? false),
    walking_speed: (raw?.walking_speed as TravellerProfile['walking_speed']) || 'normal',
    alert_tone: (raw?.alert_tone as TravellerProfile['alert_tone']) || 'standard',
    language: (raw?.language as TravellerProfile['language']) || 'en',
    early_threshold_enabled: raw?.early_threshold_enabled !== undefined ? Boolean(raw.early_threshold_enabled) : true,
    custom_act_threshold:
      raw?.custom_act_threshold !== undefined && raw.custom_act_threshold !== null
        ? Number(raw.custom_act_threshold)
        : null,
    sns_sms: raw?.sns_sms ?? null,
    sns_email: raw?.sns_email ?? null,
    sns_push_enabled: raw?.sns_push_enabled !== undefined ? Boolean(raw.sns_push_enabled) : true,
  };
}

function toCandidate(raw: Partial<CandidateTrain>): CandidateTrain {
  return {
    train_number: String(raw.train_number || ''),
    train_name: String(raw.train_name || ''),
    origin_station: String(raw.origin_station || ''),
    destination_station: String(raw.destination_station || ''),
    scheduled_departure: String(raw.scheduled_departure || ''),
    scheduled_arrival: String(raw.scheduled_arrival || ''),
    estimated_delay_minutes: Number(raw.estimated_delay_minutes ?? 0.0),
    boarding_cutoff_minutes: Number(raw.boarding_cutoff_minutes ?? 3),
    platform: raw.platform ?? null,
    platform_verified: Boolean(raw.platform_verified ?? false),
    source: raw.source || 'USER_INPUT',
  };
}

function authorizeIngestion(req: Request, res: Response): boolean {
  if (process.env.NODE_ENV !== 'production') return true;

  const configuredKey = process.env.RAILMIST_INGEST_API_KEY;
  if (!configuredKey) {
    res.status(503).json({ detail: 'Ingestion API key is not configured.' });
    return false;
  }

  const suppliedKey = req.header('x-railmist-ingest-key') || '';
  const configured = Buffer.from(configuredKey);
  const supplied = Buffer.from(suppliedKey);
  if (supplied.length !== configured.length || !timingSafeEqual(supplied, configured)) {
    res.status(401).json({ detail: 'Unauthorized ingestion request.' });
    return false;
  }
  return true;
}

function validateLegsOrder(leg1: TrainLeg, leg2: TrainLeg): string | null {
  const l1Dep = new Date(leg1.scheduled_departure).getTime();
  const l1Arr = new Date(leg1.scheduled_arrival).getTime();
  const l2Dep = new Date(leg2.scheduled_departure).getTime();
  const l2Arr = new Date(leg2.scheduled_arrival).getTime();

  if (Number.isNaN(l1Dep) || Number.isNaN(l1Arr) || Number.isNaN(l2Dep) || Number.isNaN(l2Arr)) {
    return 'Invalid scheduled date/time on train legs.';
  }
  if (l1Arr <= l1Dep) {
    return 'Leg 1 scheduled arrival must be after Leg 1 scheduled departure.';
  }
  if (l2Dep <= l1Arr) {
    return 'Leg 2 scheduled departure must be after Leg 1 scheduled arrival.';
  }
  if (l2Arr <= l2Dep) {
    return 'Leg 2 scheduled arrival must be after Leg 2 scheduled departure.';
  }
  return null;
}

export function registerApiRoutes(app: Express): MemoryDhundhRuntime {
  const runtime = wireRuntimeHandlers(new MemoryDhundhRuntime());
  app.use(express.json());

  app.get('/health', (_req: Request, res: Response) => {
    const alarms = runtime.evaluateAlarms();
    res.json({
      status: 'ok',
      service: 'dhundh-fog-mode',
      runtime_mode: runtime.modeName,
      aws_live: false,
      telemetry: alarms,
    });
  });

  app.post('/api/journeys', (req: Request, res: Response) => {
    const body = req.body || {};
    const leg1: TrainLeg = body.leg1;
    const leg2: TrainLeg = body.leg2;
    if (!leg1 || !leg2) {
      return res.status(400).json({ detail: 'Both leg1 and leg2 are required.' });
    }
    const legErr = validateLegsOrder(leg1, leg2);
    if (legErr) {
      return res.status(400).json({ detail: legErr });
    }

    const jid = body.journey_id || `j-${crypto.randomBytes(4).toString('hex')}`;
    const journey: Journey = {
      journey_id: jid,
      title: String(body.title || 'My Journey'),
      leg1: {
        ...leg1,
        platform: leg1.platform ?? null,
        platform_verified: Boolean(leg1.platform_verified),
      },
      leg2: {
        ...leg2,
        platform: leg2.platform ?? null,
        platform_verified: Boolean(leg2.platform_verified),
      },
      junction_station: String(body.junction_station || ''),
      station_layout: (body.station_layout as StationLayout) || 'major_junction_overbridge',
      boarding_cutoff_minutes: Number(body.boarding_cutoff_minutes ?? 3),
      traveller: toTraveller(body.traveller),
      armed: false,
      status: 'DRAFT',
      corridor_id: String(body.corridor_id || 'NORTH_FOG_CORRIDOR'),
      created_at: new Date().toISOString(),
    };
    runtime.saveJourney(journey);
    if (Array.isArray(body.candidates) && body.candidates.length > 0) {
      runtime.putCandidates(jid, body.candidates.map(toCandidate));
    }
    return res.status(201).json({ journey });
  });

  app.get('/api/journeys', (_req: Request, res: Response) => {
    const journeys = runtime.listJourneys();
    const items = journeys.map((j) => ({
      journey: j,
      latest_assessment: runtime.getLatestAssessment(j.journey_id),
      schedule: runtime.getSchedule(j.journey_id),
    }));
    res.json({ journeys: items, runtime_mode: runtime.modeName });
  });

  app.get('/api/journeys/:journeyId', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const latest = runtime.getLatestAssessment(journeyId);
    return res.json({
      journey,
      latest_assessment: latest,
      decision_explanation: latest ? buildDecisionExplanation(journey, latest) : null,
      assessment_history: runtime.listAssessmentHistory(journeyId),
      schedule: runtime.getSchedule(journeyId),
      notifications: runtime.listNotifications(journeyId),
      candidates: runtime.getCandidates(journeyId).map((c) => ({
        train_number: c.train_number,
        train_name: c.train_name,
        scheduled_departure: c.scheduled_departure,
        scheduled_arrival: c.scheduled_arrival,
        platform: c.platform_verified ? c.platform : null,
        platform_verified: c.platform_verified,
        source: c.source,
      })),
      cached_at: new Date().toISOString(),
      runtime_mode: runtime.modeName,
    });
  });

  app.patch('/api/journeys/:journeyId', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const body = req.body || {};
    const newLeg1: TrainLeg = body.leg1 ? { ...body.leg1, platform: body.leg1.platform ?? null, platform_verified: Boolean(body.leg1.platform_verified) } : journey.leg1;
    const newLeg2: TrainLeg = body.leg2 ? { ...body.leg2, platform: body.leg2.platform ?? null, platform_verified: Boolean(body.leg2.platform_verified) } : journey.leg2;

    const legErr = validateLegsOrder(newLeg1, newLeg2);
    if (legErr) {
      return res.status(400).json({ detail: legErr });
    }

    const updated: Journey = {
      ...journey,
      title: body.title !== undefined && body.title !== null ? String(body.title) : journey.title,
      junction_station:
        body.junction_station !== undefined && body.junction_station !== null
          ? String(body.junction_station)
          : journey.junction_station,
      station_layout:
        body.station_layout !== undefined && body.station_layout !== null
          ? (body.station_layout as StationLayout)
          : journey.station_layout,
      boarding_cutoff_minutes:
        body.boarding_cutoff_minutes !== undefined && body.boarding_cutoff_minutes !== null
          ? Number(body.boarding_cutoff_minutes)
          : journey.boarding_cutoff_minutes,
      corridor_id:
        body.corridor_id !== undefined && body.corridor_id !== null
          ? String(body.corridor_id)
          : journey.corridor_id,
      leg1: newLeg1,
      leg2: newLeg2,
    };
    runtime.saveJourney(updated);

    let assessment = null;
    if (updated.armed) {
      const prevEval = runtime.getLatestAssessment(journeyId);
      const evalAt = prevEval?.evaluated_at || new Date().toISOString();
      assessment = handleRiskEvaluation(runtime, { journey_id: journeyId, evaluated_at: evalAt });
    }
    return res.json({ journey: updated, assessment });
  });

  app.get('/api/journeys/:journeyId/assessments', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    return res.json({
      journey_id: journeyId,
      assessments: runtime.listAssessmentHistory(journeyId),
    });
  });

  app.patch('/api/journeys/:journeyId/profile', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const updated: Journey = {
      ...journey,
      traveller: toTraveller(req.body),
    };
    runtime.saveJourney(updated);
    let assessment = null;
    if (updated.armed) {
      const prevEval = runtime.getLatestAssessment(journeyId);
      const evalAt = prevEval?.evaluated_at || new Date().toISOString();
      assessment = handleRiskEvaluation(runtime, { journey_id: journeyId, evaluated_at: evalAt });
    }
    return res.json({ journey: updated, assessment });
  });

  app.post('/api/journeys/:journeyId/candidates', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const list = Array.isArray(req.body) ? req.body.map(toCandidate) : [];
    runtime.putCandidates(journeyId, list);
    return res.json({ journey_id: journeyId, candidates_saved: list.length });
  });

  app.post('/api/journeys/:journeyId/arm', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const armedJourney: Journey = { ...journey, armed: true, status: 'ARMED' };
    runtime.saveJourney(armedJourney);
    const schedule = runtime.createSchedule(journeyId, 60, 0);
    const assessment = handleRiskEvaluation(runtime, {
      journey_id: journeyId,
      evaluated_at: new Date().toISOString(),
    });
    return res.json({ journey: armedJourney, schedule, assessment });
  });

  app.post('/api/journeys/:journeyId/disarm', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const body = req.body || {};
    const closedJourney: Journey = { ...journey, armed: false, status: 'COMPLETED' };
    runtime.saveJourney(closedJourney);
    const scheduleDeleted = runtime.deleteSchedule(journeyId);

    const latest = runtime.getLatestAssessment(journeyId);
    const notifs = runtime.listNotifications(journeyId);
    const historyEntry = {
      history_id: `hist-${crypto.randomBytes(4).toString('hex')}`,
      journey_id: journeyId,
      title: journey.title,
      route: `${journey.leg1.origin_station} → ${journey.junction_station} → ${journey.leg2.destination_station}`,
      leg1_train: journey.leg1.train_number,
      leg2_train: journey.leg2.train_number,
      final_state: latest ? latest.state : 'UNKNOWN',
      final_p_miss: latest ? latest.p_miss : null,
      notifications_sent: notifs.length,
      outcome: String(body.outcome || 'COMPLETED'),
      caught_original_leg2: body.caught_original_leg2 ?? null,
      took_backup_train: body.took_backup_train ?? null,
      notes: String(body.notes || ''),
      is_simulated: latest ? latest.is_simulated : false,
      closed_at: new Date().toISOString(),
    };
    runtime.saveHistoryEntry(historyEntry);
    return res.json({
      journey: closedJourney,
      schedule_deleted: scheduleDeleted,
      history_entry: historyEntry,
    });
  });

  app.post('/api/ingest/observation', (req: Request, res: Response) => {
    if (!authorizeIngestion(req, res)) return;
    const result = handleIngest(runtime, req.body || {}, true);
    res.json(result);
  });

  app.post('/api/journeys/:journeyId/platform-change', (req: Request, res: Response) => {
    if (!authorizeIngestion(req, res)) return;
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const body = req.body || {};
    const latest = runtime.getLatestAssessment(journeyId);
    const evalAt = body.evaluated_at || latest?.evaluated_at || new Date().toISOString();
    const result = handleIngest(
      runtime,
      {
        journey_id: journeyId,
        evaluated_at: evalAt,
        platform_update: {
          leg: body.leg || 'leg2',
          platform: body.platform,
          verified: body.verified !== undefined ? Boolean(body.verified) : true,
        },
      },
      true
    );
    return res.json(result);
  });

  app.post('/api/journeys/:journeyId/what-if', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const body = req.body || {};
    const latest = runtime.getLatestAssessment(journeyId);
    const evaluatedAt = body.evaluated_at
      ? new Date(body.evaluated_at)
      : latest?.evaluated_at
        ? new Date(latest.evaluated_at)
        : new Date();
    const nowEpoch = Math.floor(evaluatedAt.getTime() / 1000);
    const corridorObs = runtime.getCorridorObservations(journey.corridor_id, nowEpoch);
    const candidates = runtime.getCandidates(journeyId);

    const simAssessment = runWhatIfSimulation({
      journey,
      evaluatedAt,
      leg1DelayMinutes: Number(body.leg1_delay_minutes ?? 0),
      leg2DelayMinutes: Number(body.leg2_delay_minutes ?? 0),
      transferAdjustmentMinutes: Number(body.transfer_adjustment_minutes ?? 0),
      observationAgeMinutes: Number(body.observation_age_minutes ?? 2),
      corridorObservations: corridorObs,
      candidates,
      leg1PlatformOverride: body.leg1_platform_override ?? null,
      leg1PlatformVerifiedOverride: body.leg1_platform_verified_override ?? null,
      leg2PlatformOverride: body.leg2_platform_override ?? null,
      leg2PlatformVerifiedOverride: body.leg2_platform_verified_override ?? null,
      fogSeverityOverride: (body.fog_severity_override as FogSeverity | null) ?? null,
    });

    return res.json({
      baseline: latest,
      simulated: simAssessment,
      simulated_explanation: buildDecisionExplanation(journey, simAssessment),
    });
  });

  app.get('/api/journeys/:journeyId/alternatives', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    let latest = runtime.getLatestAssessment(journeyId);
    if (!latest) {
      latest = handleRiskEvaluation(runtime, { journey_id: journeyId });
    }
    return res.json({
      journey_id: journeyId,
      state: latest.state,
      p_miss: latest.p_miss,
      is_simulated: latest.is_simulated,
      data_label: latest.data_label,
      alternatives: latest.alternatives,
    });
  });

  app.get('/api/journeys/:journeyId/fog-intelligence', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    let latest = runtime.getLatestAssessment(journeyId);
    if (!latest) {
      latest = handleRiskEvaluation(runtime, { journey_id: journeyId });
    }

    const evalDt = new Date(latest.evaluated_at);
    const nowEpoch = Math.floor(evalDt.getTime() / 1000);
    const corridorObs = runtime.getCorridorObservations(journey.corridor_id, nowEpoch);
    const leg1Obs = runtime.getLatestObservation(journeyId, 'leg1', nowEpoch);
    const baseDelay = leg1Obs ? leg1Obs.delay_minutes : 0.0;
    const leg2Obs = runtime.getLatestObservation(journeyId, 'leg2', nowEpoch);
    const leg2Delay = leg2Obs ? leg2Obs.delay_minutes : 0.0;

    const ageCurve = [2.0, 6.0, 10.0, 14.0, 20.0, 28.0].map((ageMin) => {
      const sim = runWhatIfSimulation({
        journey,
        evaluatedAt: evalDt,
        leg1DelayMinutes: baseDelay,
        leg2DelayMinutes: leg2Delay,
        observationAgeMinutes: ageMin,
        corridorObservations: corridorObs,
      });
      return {
        age_minutes: ageMin,
        freshness: sim.leg1_freshness.label,
        uncertainty_spread_minutes: roundTo(
          sim.leg1_freshness.uncertainty_spread_minutes * sim.fog.uncertainty_multiplier,
          2
        ),
        p_miss: sim.p_miss,
        state: sim.state,
      };
    });

    return res.json({
      journey_id: journeyId,
      fog: latest.fog,
      leg1_freshness: latest.leg1_freshness,
      corridor_trains: corridorObs.map((c) => ({
        train_number: c.train_number,
        train_name: c.train_name,
        delay_minutes: c.delay_minutes,
        observed_at: c.observed_at,
        distance_ahead_km: c.distance_ahead_km,
        source: c.source,
      })),
      age_uncertainty_curve: ageCurve,
      why_factors: latest.why_factors,
    });
  });

  app.get('/api/journeys/:journeyId/notifications', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const alertRec = runtime.getAlertState(journeyId);
    return res.json({
      journey_id: journeyId,
      notifications: runtime.listNotifications(journeyId),
      event_bus_log: runtime.listEvents(journeyId),
      alert_state: alertRec
        ? {
            version: alertRec.version,
            last_state: alertRec.last_state,
            last_alerted_p_miss: alertRec.last_alerted_p_miss,
            last_dedup_key: alertRec.last_dedup_key,
          }
        : null,
    });
  });

  app.get('/api/history', (_req: Request, res: Response) => {
    res.json({ history: runtime.listHistory() });
  });

  app.get('/api/history/:journeyId', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const journey = runtime.getJourney(journeyId);
    if (!journey) {
      return res.status(404).json({ detail: `Journey '${journeyId}' not found` });
    }
    const historyMatch =
      runtime.listHistory().find((h) => h.journey_id === journeyId) || null;
    return res.json({
      journey,
      history_entry: historyMatch,
      assessments: runtime.listAssessmentHistory(journeyId),
      notifications: runtime.listNotifications(journeyId),
      events: runtime.listEvents(journeyId),
    });
  });

  app.get('/api/providers', (_req: Request, res: Response) => {
    res.json(getProviderRegistrySummary());
  });

  app.get('/api/replay/scenarios', (_req: Request, res: Response) => {
    res.json({ scenarios: listScenariosMetadata() });
  });

  app.post('/api/replay/:scenarioId/start', (req: Request, res: Response) => {
    const scenarioId = String(req.params.scenarioId);
    const journeyId = typeof req.query.journey_id === 'string' ? req.query.journey_id : undefined;
    res.json(startReplayScenario(runtime, scenarioId, journeyId));
  });

  app.post('/api/replay/:journeyId/step', (req: Request, res: Response) => {
    const journeyId = String(req.params.journeyId);
    const body = req.body || {};
    const scenarioId = String(body.scenario_id || 'ananya_winter_fog');
    const stepIndex = Number(body.step_index ?? 0);
    res.json(runReplayStep(runtime, scenarioId, journeyId, stepIndex));
  });

  app.post('/api/replay/:scenarioId/run-all', (req: Request, res: Response) => {
    const scenarioId = String(req.params.scenarioId);
    const journeyId = typeof req.query.journey_id === 'string' ? req.query.journey_id : undefined;
    res.json(runFullReplay(runtime, scenarioId, journeyId));
  });

  app.get('/api/telemetry/alarms', (_req: Request, res: Response) => {
    res.json(runtime.evaluateAlarms());
  });

  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || 500;
    res.status(status).json({ detail: err.message || 'Internal server error' });
  });

  return runtime;
}
