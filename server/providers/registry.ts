import type { ProviderHealth } from './contracts.ts';

export function getProviderRegistrySummary() {
  const apiKey = (process.env.DHUNDH_LIVE_RAIL_API_KEY || '').trim();
  const apiUrl = (process.env.DHUNDH_LIVE_RAIL_API_URL || '').trim();
  const liveConfigured = Boolean(apiKey && apiUrl);
  // Configuration alone does not mean an authorized adapter is connected.
  const liveConnected = false;

  const providers = [
    {
      provider_id: 'simulation_replay',
      display_name: 'Fog-Night Replay Simulator',
      source_kind: 'SIMULATION_REPLAY',
      is_live: false,
      configured: true,
      requires_api_key: false,
      rate_limit_note: 'Unlimited (local deterministic scenarios)',
      licensing_note: 'Simulated data for local validation and demonstration',
      status_detail: 'Active — runs ananya_winter_fog and platform_shift_wheelchair scenarios.',
    },
    {
      provider_id: 'manual_ingest',
      display_name: 'Manual Observation & Platform Feed',
      source_kind: 'USER_INPUT',
      is_live: false,
      configured: true,
      requires_api_key: false,
      rate_limit_note: 'Local API rate-controlled',
      licensing_note: 'Operator or passenger-entered updates',
      status_detail: 'Active via POST /api/ingest/observation and platform-change endpoints.',
    },
    {
      provider_id: 'indian_railways_live',
      display_name: 'Live Railway Running-Status Adapter (CRIS/NTES or Partner API)',
      source_kind: 'LIVE_FEED',
      is_live: liveConnected,
      configured: liveConfigured,
      requires_api_key: true,
      rate_limit_note: 'Provider-dependent (typically 60-300 req/min on commercial tiers)',
      licensing_note: 'Requires authorized CRIS/IRCTC partner agreement or licensed aggregator key',
      status_detail: liveConfigured
        ? 'Configuration present, but no authorized live adapter is connected.'
        : 'Not connected — no live railway API key configured; falling back to Simulation/Manual feeds.',
    },
  ];

  const liveHealth: ProviderHealth = liveConfigured
    ? { available: true, status: 'degraded', checked_at: new Date().toISOString(), detail: 'Configured, but no authorized live adapter is connected.' }
    : { available: false, status: 'unavailable', checked_at: new Date().toISOString(), detail: 'No live provider configuration.' };

  return {
    live_feed_connected: liveConnected,
    active_mode: 'SIMULATION_AND_MANUAL',
    provider_health: {
      simulation_replay: { available: true, status: 'healthy', checked_at: new Date().toISOString() },
      manual_ingest: { available: true, status: 'healthy', checked_at: new Date().toISOString() },
      indian_railways_live: liveConfigured
        ? { ...liveHealth, status: 'degraded', available: false, detail: 'Configuration present, but no authorized live adapter is connected.' }
        : liveHealth,
    },
    labelling_policy: {
      LIVE: 'Direct authorized feed <= 6 min old',
      ESTIMATED: 'Feed 6-12 min old or corridor heuristic prior',
      STALE: 'Feed >= 12 min old or missing observation',
      SIMULATION: 'Scripted replay or What-If scenario (never presented as live)',
    },
    providers,
  };
}
