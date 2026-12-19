export interface RailwayObservation {
  train_number: string;
  observed_at: string;
  delay_minutes: number;
  source: 'LIVE_FEED' | 'SIMULATION_REPLAY' | 'USER_INPUT';
  source_name: string;
  platform?: string | null;
  platform_verified?: boolean;
}

export interface ProviderHealth {
  available: boolean;
  status: 'healthy' | 'degraded' | 'unavailable';
  checked_at: string;
  detail?: string;
}

export interface RailwayProvider {
  providerId: string;
  sourceKind: 'LIVE_FEED' | 'SIMULATION_REPLAY' | 'USER_INPUT';
  health(): Promise<ProviderHealth>;
  fetchObservations(trainNumbers: string[]): Promise<RailwayObservation[]>;
}

export function normalizeObservation(raw: unknown): RailwayObservation | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.train_number !== 'string' || typeof value.observed_at !== 'string') return null;
  if (typeof value.delay_minutes !== 'number' || !Number.isFinite(value.delay_minutes)) return null;
  const observedAt = new Date(value.observed_at);
  if (Number.isNaN(observedAt.getTime())) return null;
  const source =
    value.source === 'LIVE_FEED' || value.source === 'SIMULATION_REPLAY' || value.source === 'USER_INPUT'
      ? value.source
      : null;
  if (!source || typeof value.source_name !== 'string') return null;
  return {
    train_number: value.train_number,
    observed_at: observedAt.toISOString(),
    delay_minutes: Math.max(0, value.delay_minutes),
    source,
    source_name: value.source_name,
    platform: typeof value.platform === 'string' ? value.platform : null,
    platform_verified: Boolean(value.platform_verified),
  };
}

export async function fetchWithTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Provider operation timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([operation(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
