import crypto from 'node:crypto';
import type {
  AlertStateRecord,
  CandidateTrain,
  CorridorTrainObservation,
  EventBusEntry,
  HistoryEntry,
  Journey,
  NotificationEntry,
  RiskAssessment,
  RiskState,
  ScheduleInfo,
  TrainObservation,
} from '../types.ts';

interface StoredObservation {
  id: number;
  journey_id: string;
  leg: string;
  observed_at: string;
  ttl_epoch: number;
  payload: TrainObservation;
}

interface StoredCorridorObs {
  ttl_epoch: number;
  payload: CorridorTrainObservation;
}

export class MemoryDhundhRuntime {
  readonly modeName = 'local_memory_emulator';

  private trips = new Map<string, { journey: Journey; updatedAt: string; assessment: RiskAssessment | null }>();
  private assessmentHistory = new Map<string, RiskAssessment[]>();
  private observations: StoredObservation[] = [];
  private obsSeq = 1;
  private corridorObservations = new Map<string, Map<string, StoredCorridorObs>>();
  private candidates = new Map<string, CandidateTrain[]>();
  private alertStates = new Map<string, AlertStateRecord>();
  private notifications = new Map<string, NotificationEntry[]>();
  private history: HistoryEntry[] = [];
  private schedules = new Map<string, ScheduleInfo>();
  private eventBusLog: EventBusEntry[] = [];
  private eventHandlers = new Map<string, Array<(envelope: EventBusEntry) => void>>();

  private nowEpoch(now?: Date): number {
    return Math.floor((now || new Date()).getTime() / 1000);
  }

  saveJourney(journey: Journey): void {
    const existing = this.trips.get(journey.journey_id);
    this.trips.set(journey.journey_id, {
      journey,
      updatedAt: new Date().toISOString(),
      assessment: existing ? existing.assessment : null,
    });
  }

  resetJourneyRuntimeState(journeyId: string, corridorId: string): void {
    this.observations = this.observations.filter((o) => o.journey_id !== journeyId);
    this.corridorObservations.delete(corridorId);
    this.alertStates.delete(journeyId);
    this.notifications.delete(journeyId);
    this.eventBusLog = this.eventBusLog.filter((e) => e.journey_id !== journeyId);
    this.assessmentHistory.delete(journeyId);
  }

  getJourney(journeyId: string): Journey | null {
    return this.trips.get(journeyId)?.journey || null;
  }

  listJourneys(): Journey[] {
    return Array.from(this.trips.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((t) => t.journey);
  }

  saveLatestAssessment(journeyId: string, assessment: RiskAssessment): void {
    const existing = this.trips.get(journeyId);
    if (existing) {
      existing.assessment = assessment;
      existing.updatedAt = new Date().toISOString();
    }
    const hist = this.assessmentHistory.get(journeyId) || [];
    hist.push(assessment);
    this.assessmentHistory.set(journeyId, hist);
  }

  getLatestAssessment(journeyId: string): RiskAssessment | null {
    return this.trips.get(journeyId)?.assessment || null;
  }

  listAssessmentHistory(journeyId: string): RiskAssessment[] {
    return [...(this.assessmentHistory.get(journeyId) || [])];
  }

  putObservation(
    journeyId: string,
    leg: string,
    observation: TrainObservation,
    ttlSeconds = 21600
  ): number {
    const ttlEpoch = Math.floor(new Date(observation.observed_at).getTime() / 1000) + ttlSeconds;
    this.observations.push({
      id: this.obsSeq++,
      journey_id: journeyId,
      leg,
      observed_at: observation.observed_at,
      ttl_epoch: ttlEpoch,
      payload: observation,
    });
    return ttlEpoch;
  }

  getLatestObservation(
    journeyId: string,
    leg: string,
    nowEpochOverride?: number
  ): TrainObservation | null {
    const cutoff = nowEpochOverride !== undefined ? nowEpochOverride : this.nowEpoch();
    this.observations = this.observations.filter((o) => o.ttl_epoch > cutoff);
    const matching = this.observations
      .filter((o) => o.journey_id === journeyId && o.leg === leg && o.ttl_epoch > cutoff)
      .sort((a, b) => {
        const cmp = b.observed_at.localeCompare(a.observed_at);
        return cmp !== 0 ? cmp : b.id - a.id;
      });
    return matching.length ? matching[0].payload : null;
  }

  putCorridorObservation(
    corridorId: string,
    observation: CorridorTrainObservation,
    ttlSeconds = 21600
  ): void {
    const ttlEpoch = Math.floor(new Date(observation.observed_at).getTime() / 1000) + ttlSeconds;
    let map = this.corridorObservations.get(corridorId);
    if (!map) {
      map = new Map();
      this.corridorObservations.set(corridorId, map);
    }
    map.set(observation.train_number, { ttl_epoch: ttlEpoch, payload: observation });
  }

  getCorridorObservations(
    corridorId: string,
    nowEpochOverride?: number
  ): CorridorTrainObservation[] {
    const cutoff = nowEpochOverride !== undefined ? nowEpochOverride : this.nowEpoch();
    const map = this.corridorObservations.get(corridorId);
    if (!map) return [];
    const results: CorridorTrainObservation[] = [];
    for (const [trainNo, entry] of map.entries()) {
      if (entry.ttl_epoch <= cutoff) {
        map.delete(trainNo);
      } else {
        results.push(entry.payload);
      }
    }
    return results;
  }

  putCandidates(journeyId: string, candidates: CandidateTrain[]): void {
    this.candidates.set(journeyId, candidates);
  }

  getCandidates(journeyId: string): CandidateTrain[] {
    return [...(this.candidates.get(journeyId) || [])];
  }

  getAlertState(journeyId: string): AlertStateRecord | null {
    return this.alertStates.get(journeyId) || null;
  }

  conditionalPutAlertState(params: {
    journeyId: string;
    expectedVersion: number;
    newState: RiskState;
    pMiss: number;
    dedupKey: string;
    alertAt: string;
  }): boolean {
    const { journeyId, expectedVersion, newState, pMiss, dedupKey, alertAt } = params;
    const existing = this.alertStates.get(journeyId);
    if (!existing) {
      if (expectedVersion !== 0) return false;
      this.alertStates.set(journeyId, {
        journey_id: journeyId,
        version: 1,
        last_state: newState,
        last_alerted_p_miss: pMiss,
        last_dedup_key: dedupKey,
        last_alert_at: alertAt,
      });
      return true;
    }

    if (existing.version !== expectedVersion || existing.last_dedup_key === dedupKey) {
      return false;
    }

    this.alertStates.set(journeyId, {
      journey_id: journeyId,
      version: existing.version + 1,
      last_state: newState,
      last_alerted_p_miss: pMiss,
      last_dedup_key: dedupKey,
      last_alert_at: alertAt,
    });
    return true;
  }

  recordNotification(entry: NotificationEntry): void {
    const list = this.notifications.get(entry.journey_id) || [];
    list.unshift(entry);
    this.notifications.set(entry.journey_id, list);
  }

  listNotifications(journeyId: string): NotificationEntry[] {
    return [...(this.notifications.get(journeyId) || [])];
  }

  saveHistoryEntry(entry: HistoryEntry): void {
    this.history.unshift(entry);
  }

  listHistory(): HistoryEntry[] {
    return [...this.history];
  }

  createSchedule(journeyId: string, intervalSeconds = 60, maxRetries = 0): ScheduleInfo {
    const nowIso = new Date().toISOString();
    const existing = this.schedules.get(journeyId);
    const info: ScheduleInfo = {
      journey_id: journeyId,
      schedule_name: `dhundh-monitor-${journeyId}`,
      interval_seconds: intervalSeconds,
      max_retries: maxRetries,
      status: 'ENABLED',
      created_at: existing ? existing.created_at : nowIso,
      last_heartbeat_at: nowIso,
    };
    this.schedules.set(journeyId, info);
    return info;
  }

  deleteSchedule(journeyId: string): boolean {
    return this.schedules.delete(journeyId);
  }

  getSchedule(journeyId: string): ScheduleInfo | null {
    return this.schedules.get(journeyId) || null;
  }

  listSchedules(): ScheduleInfo[] {
    return Array.from(this.schedules.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }

  touchScheduleHeartbeat(journeyId: string, timestamp: Date): void {
    const sched = this.schedules.get(journeyId);
    if (sched) {
      sched.last_heartbeat_at = timestamp.toISOString();
    }
  }

  registerEventHandler(detailType: string, handler: (envelope: EventBusEntry) => void): void {
    const handlers = this.eventHandlers.get(detailType) || [];
    handlers.push(handler);
    this.eventHandlers.set(detailType, handlers);
  }

  publishEvent(source: string, detailType: string, detail: Record<string, unknown>): EventBusEntry {
    const envelope: EventBusEntry = {
      event_id: crypto.randomUUID(),
      journey_id: typeof detail.journey_id === 'string' ? detail.journey_id : null,
      source,
      detail_type: detailType,
      created_at: new Date().toISOString(),
      detail,
    };
    this.eventBusLog.unshift(envelope);
    for (const handler of this.eventHandlers.get(detailType) || []) {
      handler(envelope);
    }
    return envelope;
  }

  listEvents(journeyId?: string): EventBusEntry[] {
    if (journeyId) {
      return this.eventBusLog.filter((e) => e.journey_id === journeyId);
    }
    return [...this.eventBusLog];
  }

  publishSnsAlert(params: {
    journeyId: string;
    subject: string;
    message: string;
    channels: string[];
    metadata: NotificationEntry['metadata'];
  }): NotificationEntry {
    const entry: NotificationEntry = {
      notification_id: `local-sns-${crypto.randomUUID()}`,
      journey_id: params.journeyId,
      subject: params.subject,
      message: params.message,
      channels: params.channels,
      delivery_mode: 'LOCAL_SNS_RUNTIME',
      status: 'DELIVERED_LOCAL',
      created_at: new Date().toISOString(),
      metadata: params.metadata,
    };
    this.recordNotification(entry);
    return entry;
  }

  recordMetric(_name: string, _value: number, _dimensions: Record<string, string>): void {
    // In-memory no-op for CloudWatch metric telemetry
  }

  evaluateAlarms(now?: Date) {
    const ref = now || new Date();
    const alarms: Array<{ alarm: string; state: string; journey_id?: string; detail: string }> = [];
    const schedules = this.listSchedules();
    for (const sched of schedules) {
      if (sched.last_heartbeat_at) {
        const lagSec = (ref.getTime() - new Date(sched.last_heartbeat_at).getTime()) / 1000.0;
        if (lagSec > sched.interval_seconds * 3) {
          alarms.push({
            alarm: 'StuckScheduleAlarm',
            state: 'ALARM',
            journey_id: sched.journey_id,
            detail: `Schedule heartbeat delayed by ${Math.floor(lagSec)}s`,
          });
        }
      }
    }

    const nowEpoch = Math.floor(ref.getTime() / 1000);
    for (const journey of this.listJourneys()) {
      if (!journey.armed) continue;
      const latestObs = this.getLatestObservation(journey.journey_id, 'leg1', nowEpoch);
      if (!latestObs) {
        alarms.push({
          alarm: 'SilentFeedAlarm',
          state: 'ALARM',
          journey_id: journey.journey_id,
          detail: 'Armed journey has no active Leg 1 observation',
        });
      }
    }

    return {
      runtime_mode: this.modeName,
      evaluated_at: ref.toISOString(),
      active_schedules: schedules.length,
      alarms_in_alert: alarms.length,
      alarms,
      status: alarms.length ? 'ALARM' : 'OK',
    };
  }
}
