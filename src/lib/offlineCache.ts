import type { JourneyDetailResponse } from '../api/types';

const CACHE_KEY_PREFIX = 'dhundh_journey_cache_v1_';
const LAST_ACTIVE_KEY = 'dhundh_last_journey_id_v1';
const REPLAY_BENCHMARK_KEY = 'dhundh_last_replay_benchmark_v1';

export function saveJourneyOfflineSnapshot(detail: JourneyDetailResponse): void {
  try {
    const stamped: JourneyDetailResponse = {
      ...detail,
      cached_at: detail.cached_at || new Date().toISOString(),
    };
    localStorage.setItem(
      `${CACHE_KEY_PREFIX}${detail.journey.journey_id}`,
      JSON.stringify(stamped)
    );
    localStorage.setItem(LAST_ACTIVE_KEY, detail.journey.journey_id);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadJourneyOfflineSnapshot(
  journeyId: string
): JourneyDetailResponse | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${journeyId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as JourneyDetailResponse;
    return { ...parsed, fromOfflineCache: true };
  } catch {
    return null;
  }
}

export function getLastActiveJourneyId(): string | null {
  try {
    return localStorage.getItem(LAST_ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function saveReplayBenchmark(data: unknown): void {
  try {
    localStorage.setItem(REPLAY_BENCHMARK_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function loadReplayBenchmark<T>(): T | null {
  try {
    const raw = localStorage.getItem(REPLAY_BENCHMARK_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function formatCacheAge(cachedAtIso: string): string {
  const diffMin = Math.max(
    0,
    Math.round((Date.now() - new Date(cachedAtIso).getTime()) / 60000)
  );
  if (diffMin < 1) return 'cached <1 min ago (Stale · Offline)';
  return `cached ${diffMin} min ago (Stale · Offline)`;
}
