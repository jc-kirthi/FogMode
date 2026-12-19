export type RiskState = 'CALM' | 'WATCH' | 'ACT' | 'UNKNOWN';
export type FreshnessLabel = 'Live' | 'Estimated' | 'Stale';
export type DataSourceKind =
  | 'LIVE_FEED'
  | 'SIMULATION_REPLAY'
  | 'ESTIMATED_CORRIDOR'
  | 'WHAT_IF_SIMULATION'
  | 'USER_INPUT';

export type StationLayout =
  | 'small_overbridge'
  | 'major_junction_overbridge'
  | 'subway_escalator'
  | 'terminal_concourse';

export type FogSeverity = 'CLEAR' | 'MODERATE_FOG' | 'DENSE_FOG' | 'SEVERE_FOG';

export interface TrainLeg {
  train_number: string;
  train_name: string;
  origin_station: string;
  destination_station: string;
  scheduled_departure: string;
  scheduled_arrival: string;
  platform: string | null;
  platform_verified: boolean;
}

export interface TravellerProfile {
  elderly: boolean;
  luggage_count: number;
  heavy_luggage: boolean;
  wheelchair: boolean;
  walking_speed: 'slow' | 'normal' | 'brisk';
  alert_tone: 'gentle' | 'standard' | 'early';
  language: 'en' | 'hi';
  early_threshold_enabled: boolean;
  custom_act_threshold: number | null;
  sns_sms: string | null;
  sns_email: string | null;
  sns_push_enabled: boolean;
}

export interface Journey {
  journey_id: string;
  title: string;
  leg1: TrainLeg;
  leg2: TrainLeg;
  junction_station: string;
  station_layout: StationLayout;
  boarding_cutoff_minutes: number;
  traveller: TravellerProfile;
  armed: boolean;
  status: string;
  corridor_id: string;
  created_at: string | null;
}

export interface FreshnessAssessment {
  label: FreshnessLabel;
  age_minutes: number;
  source: DataSourceKind;
  source_name: string;
  is_simulated: boolean;
  is_stale: boolean;
  uncertainty_spread_minutes: number;
}

export interface TransferEstimate {
  min_minutes: number;
  mode_minutes: number;
  max_minutes: number;
  same_platform: boolean;
  platform_verified: boolean;
  from_platform: string | null;
  to_platform: string | null;
  factors: string[];
}

export interface FogCorridorAnalysis {
  corridor_id: string;
  severity: FogSeverity;
  trains_analysed: number;
  severe_delay_count: number;
  mean_corridor_delay_minutes: number;
  drift_per_minute: number;
  uncertainty_multiplier: number;
  source: DataSourceKind;
  is_simulated: boolean;
  summary: string;
  factors: string[];
}

export interface AlertDecision {
  should_notify: boolean;
  reason: string;
  state: RiskState;
  expected_miss_cost: number;
  false_alarm_cost: number;
  cost_ratio: number;
  lead_time_minutes: number;
  has_action_lead_time: boolean;
  dedup_key: string;
  tone: string;
  act_threshold_used: number;
  threshold_explanation: string;
}

export interface RankedAlternative {
  train_number: string;
  train_name: string;
  scheduled_departure: string;
  expected_departure: string;
  scheduled_arrival: string;
  expected_arrival: string;
  catch_probability: number;
  wait_minutes: number;
  platform: string | null;
  platform_verified: boolean;
  platform_display: string;
  score: number;
  rank: number;
  explanation: string;
  source: DataSourceKind;
  is_simulated: boolean;
}

export interface RiskAssessment {
  journey_id: string;
  evaluated_at: string;
  state: RiskState;
  p_miss: number;
  sample_count: number;
  scheduled_buffer_minutes: number;
  expected_margin_minutes: number;
  margin_p10_minutes: number;
  margin_p50_minutes: number;
  margin_p90_minutes: number;
  saved_by_leg2_delay_pct: number;
  leg1_expected_delay_minutes: number;
  leg2_expected_delay_minutes: number;
  leg1_freshness: FreshnessAssessment;
  leg2_freshness: FreshnessAssessment | null;
  transfer: TransferEstimate;
  fog: FogCorridorAnalysis;
  alert_decision: AlertDecision;
  alternatives: RankedAlternative[];
  why_factors: string[];
  headline: string;
  is_simulated: boolean;
  data_label: string;
}

export interface ScheduleInfo {
  journey_id: string;
  schedule_name: string;
  interval_seconds: number;
  max_retries: number;
  status: string;
  created_at: string;
  last_heartbeat_at: string | null;
}

export interface NotificationEntry {
  notification_id: string;
  journey_id: string;
  subject: string;
  message: string;
  channels: string[];
  delivery_mode: string;
  status: string;
  created_at: string;
  metadata?: {
    state?: RiskState;
    p_miss?: number;
    dedup_key?: string;
    tone?: string;
    is_simulated?: boolean;
    data_label?: string;
    evaluated_at?: string;
  };
}

export interface EventBusEntry {
  event_id: string;
  journey_id: string | null;
  source: string;
  detail_type: string;
  created_at: string;
  detail: Record<string, unknown>;
}

export interface AlertStateSummary {
  version: number;
  last_state: RiskState | null;
  last_alerted_p_miss: number | null;
  last_dedup_key: string | null;
}

export interface JourneySummaryItem {
  journey: Journey;
  latest_assessment: RiskAssessment | null;
  schedule: ScheduleInfo | null;
}

export interface DecisionExplanation {
  narrative: string;
  expected_leg1_arrival: string;
  expected_leg2_departure: string;
  information_received: string;
  data_freshness: string;
  estimated_delay: string;
  transfer_needed: string;
  connection_margin: string;
  fog_influence: string;
  alert_reason: string;
  next_action: string;
}

export interface JourneyDetailResponse {
  journey: Journey;
  latest_assessment: RiskAssessment | null;
  decision_explanation?: DecisionExplanation | null;
  assessment_history?: RiskAssessment[];
  schedule: ScheduleInfo | null;
  notifications: NotificationEntry[];
  candidates: Array<{
    train_number: string;
    train_name: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    platform: string | null;
    platform_verified: boolean;
    source: DataSourceKind;
  }>;
  cached_at: string;
  runtime_mode: string;
  fromOfflineCache?: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  runtime_mode: string;
  aws_live: boolean;
  telemetry: {
    runtime_mode: string;
    evaluated_at: string;
    active_schedules: number;
    alarms_in_alert: number;
    alarms: Array<{ alarm: string; state: string; journey_id?: string; detail: string }>;
    status: string;
  };
}

export interface FogIntelligenceResponse {
  journey_id: string;
  fog: FogCorridorAnalysis;
  leg1_freshness: FreshnessAssessment;
  corridor_trains: Array<{
    train_number: string;
    train_name: string;
    delay_minutes: number;
    observed_at: string;
    distance_ahead_km: number;
    source: DataSourceKind;
  }>;
  age_uncertainty_curve: Array<{
    age_minutes: number;
    freshness: FreshnessLabel;
    uncertainty_spread_minutes: number;
    p_miss: number;
    state: RiskState;
  }>;
  why_factors: string[];
}

export interface HistoryEntry {
  history_id: string;
  journey_id: string;
  title: string;
  route: string;
  leg1_train: string;
  leg2_train: string;
  final_state: RiskState | string;
  final_p_miss: number | null;
  notifications_sent: number;
  outcome: string;
  caught_original_leg2: boolean | null;
  took_backup_train: string | null;
  notes: string;
  is_simulated: boolean;
  closed_at: string;
}

export interface ReplayScenarioMeta {
  scenario_id: string;
  title: string;
  subtitle: string;
  step_count: string;
  is_simulated: string;
}

export interface ReplayStepResult {
  scenario_id: string;
  journey_id: string;
  step_index: number;
  label: string;
  clock_label: string;
  description: string;
  is_simulated: boolean;
  assessment: RiskAssessment;
  notifications_count: number;
}

export interface FullReplayResult {
  scenario_id: string;
  journey_id: string;
  title: string;
  is_simulated: boolean;
  timeline: ReplayStepResult[];
  notifications: NotificationEntry[];
  benchmark_comparison: {
    dhundh_notifications_sent: number;
    dhundh_first_warning_lead_minutes: number;
    naive_rule_description: string;
    naive_alerts_triggered: number;
    naive_stale_blind_spots: number;
  };
}

export interface HistoryDetailResponse {
  journey: Journey;
  history_entry: HistoryEntry | null;
  assessments: RiskAssessment[];
  notifications: NotificationEntry[];
  events: EventBusEntry[];
}

export interface ProviderRegistryResponse {
  live_feed_connected: boolean;
  active_mode: string;
  labelling_policy: Record<string, string>;
  provider_health?: Record<string, {
    available: boolean;
    status: 'healthy' | 'degraded' | 'unavailable';
    checked_at: string;
    detail?: string;
  }>;
  providers: Array<{
    provider_id: string;
    display_name: string;
    source_kind: DataSourceKind;
    is_live: boolean;
    configured: boolean;
    requires_api_key: boolean;
    rate_limit_note: string;
    licensing_note: string;
    status_detail: string;
  }>;
}
