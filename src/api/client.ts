import type {
  AlertStateSummary,
  DataSourceKind,
  DecisionExplanation,
  EventBusEntry,
  FogIntelligenceResponse,
  FogSeverity,
  FullReplayResult,
  HealthResponse,
  HistoryDetailResponse,
  HistoryEntry,
  Journey,
  JourneyDetailResponse,
  JourneySummaryItem,
  NotificationEntry,
  ProviderRegistryResponse,
  RankedAlternative,
  ReplayScenarioMeta,
  ReplayStepResult,
  RiskAssessment,
  ScheduleInfo,
  StationLayout,
  TravellerProfile,
} from './types';
import { getAuthenticatedIdToken } from '../lib/awsAuth';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const idToken = await getAuthenticatedIdToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // ignore json parse error
    }
    if (res.status === 401) {
      window.dispatchEvent(new Event('railmist-auth-required'));
    }
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export interface CreateJourneyPayload {
  journey_id?: string;
  title: string;
  leg1: {
    train_number: string;
    train_name: string;
    origin_station: string;
    destination_station: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    platform?: string | null;
    platform_verified: boolean;
  };
  leg2: {
    train_number: string;
    train_name: string;
    origin_station: string;
    destination_station: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    platform?: string | null;
    platform_verified: boolean;
  };
  junction_station: string;
  station_layout: StationLayout;
  boarding_cutoff_minutes: number;
  corridor_id: string;
  traveller: TravellerProfile;
  candidates: Array<{
    train_number: string;
    train_name: string;
    origin_station: string;
    destination_station: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    estimated_delay_minutes: number;
    boarding_cutoff_minutes: number;
    platform?: string | null;
    platform_verified: boolean;
    source: DataSourceKind;
  }>;
}

export const api = {
  getHealth: () => request<HealthResponse>('/health'),

  listJourneys: () =>
    request<{ journeys: JourneySummaryItem[]; runtime_mode: string }>('/api/journeys'),

  getJourney: (journeyId: string) =>
    request<JourneyDetailResponse>(`/api/journeys/${encodeURIComponent(journeyId)}`),

  createJourney: (payload: CreateJourneyPayload) =>
    request<{ journey: Journey }>('/api/journeys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateJourney: (
    journeyId: string,
    payload: Partial<
      Pick<
        CreateJourneyPayload,
        | 'title'
        | 'junction_station'
        | 'station_layout'
        | 'boarding_cutoff_minutes'
        | 'corridor_id'
        | 'leg1'
        | 'leg2'
      >
    >
  ) =>
    request<{ journey: Journey; assessment: RiskAssessment | null }>(
      `/api/journeys/${encodeURIComponent(journeyId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),

  getAssessments: (journeyId: string) =>
    request<{ journey_id: string; assessments: RiskAssessment[] }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/assessments`
    ),

  updateProfile: (journeyId: string, profile: TravellerProfile) =>
    request<{ journey: Journey; assessment: RiskAssessment | null }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/profile`,
      { method: 'PATCH', body: JSON.stringify(profile) }
    ),

  setCandidates: (
    journeyId: string,
    candidates: CreateJourneyPayload['candidates']
  ) =>
    request<{ journey_id: string; candidates_saved: number }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/candidates`,
      { method: 'POST', body: JSON.stringify(candidates) }
    ),

  armJourney: (journeyId: string) =>
    request<{ journey: Journey; schedule: ScheduleInfo; assessment: RiskAssessment }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/arm`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  disarmJourney: (
    journeyId: string,
    payload: {
      outcome: string;
      caught_original_leg2?: boolean | null;
      took_backup_train?: string | null;
      notes?: string;
    }
  ) =>
    request<{ journey: Journey; schedule_deleted: boolean; history_entry: HistoryEntry }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/disarm`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  ingestObservation: (payload: {
    journey_id: string;
    evaluated_at?: string;
    leg1_observation?: {
      train_number: string;
      observed_at: string;
      delay_minutes: number;
      source: DataSourceKind;
      source_name: string;
      platform?: string | null;
      platform_verified?: boolean;
      note?: string;
    };
    leg2_observation?: {
      train_number: string;
      observed_at: string;
      delay_minutes: number;
      source: DataSourceKind;
      source_name: string;
      platform?: string | null;
      platform_verified?: boolean;
      note?: string;
    };
  }) =>
    request<{
      journey_id: string;
      ingested: string[];
      evaluated_at: string;
      assessment: RiskAssessment;
    }>('/api/ingest/observation', { method: 'POST', body: JSON.stringify(payload) }),

  platformChange: (
    journeyId: string,
    payload: { leg: 'leg1' | 'leg2'; platform: string; verified: boolean; evaluated_at?: string }
  ) =>
    request<{
      journey_id: string;
      ingested: string[];
      evaluated_at: string;
      assessment: RiskAssessment;
    }>(`/api/journeys/${encodeURIComponent(journeyId)}/platform-change`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runWhatIf: (
    journeyId: string,
    payload: {
      leg1_delay_minutes: number;
      leg2_delay_minutes: number;
      transfer_adjustment_minutes: number;
      observation_age_minutes: number;
      leg1_platform_override?: string | null;
      leg1_platform_verified_override?: boolean | null;
      leg2_platform_override?: string | null;
      leg2_platform_verified_override?: boolean | null;
      fog_severity_override?: FogSeverity | null;
    }
  ) =>
    request<{
      baseline: RiskAssessment | null;
      simulated: RiskAssessment;
      simulated_explanation?: DecisionExplanation;
    }>(
      `/api/journeys/${encodeURIComponent(journeyId)}/what-if`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getAlternatives: (journeyId: string) =>
    request<{
      journey_id: string;
      state: string;
      p_miss: number;
      is_simulated: boolean;
      data_label: string;
      alternatives: RankedAlternative[];
    }>(`/api/journeys/${encodeURIComponent(journeyId)}/alternatives`),

  getFogIntelligence: (journeyId: string) =>
    request<FogIntelligenceResponse>(
      `/api/journeys/${encodeURIComponent(journeyId)}/fog-intelligence`
    ),

  getNotifications: (journeyId: string) =>
    request<{
      journey_id: string;
      notifications: NotificationEntry[];
      event_bus_log: EventBusEntry[];
      alert_state: AlertStateSummary | null;
    }>(`/api/journeys/${encodeURIComponent(journeyId)}/notifications`),

  getHistory: () => request<{ history: HistoryEntry[] }>('/api/history'),

  getHistoryDetail: (journeyId: string) =>
    request<HistoryDetailResponse>(`/api/history/${encodeURIComponent(journeyId)}`),

  getProviders: () => request<ProviderRegistryResponse>('/api/providers'),

  getReplayScenarios: () =>
    request<{ scenarios: ReplayScenarioMeta[] }>('/api/replay/scenarios'),

  startReplay: (scenarioId: string) =>
    request<{
      scenario_id: string;
      journey_id: string;
      title: string;
      subtitle: string;
      total_steps: number;
      is_simulated: boolean;
      initial_step: ReplayStepResult;
    }>(`/api/replay/${encodeURIComponent(scenarioId)}/start`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  stepReplay: (journeyId: string, scenarioId: string, stepIndex: number) =>
    request<ReplayStepResult>(
      `/api/replay/${encodeURIComponent(journeyId)}/step`,
      {
        method: 'POST',
        body: JSON.stringify({ scenario_id: scenarioId, step_index: stepIndex }),
      }
    ),

  runAllReplay: (scenarioId: string) =>
    request<FullReplayResult>(
      `/api/replay/${encodeURIComponent(scenarioId)}/run-all`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  getTelemetryAlarms: () => request<HealthResponse['telemetry']>('/api/telemetry/alarms'),
};
