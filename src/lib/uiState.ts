export function shouldPollArmedJourney(armed: boolean, isOffline: boolean): boolean {
  return armed && !isOffline;
}

export function canStartRequest(inFlight: boolean): boolean {
  return !inFlight;
}

export function shouldSyncEditFields(editing: boolean): boolean {
  return !editing;
}

export function classifyApiFailure(status: number | null, isOffline: boolean): string {
  if (isOffline) return 'You are offline. Showing cached data when available.';
  if (status === 401 || status === 403) return 'This action is not authorized.';
  if (status === 404) return 'The requested RailMist data was not found.';
  if (status && status >= 500) return 'RailMist is temporarily unavailable. Please try again.';
  return 'Unable to reach RailMist. Check your connection and try again.';
}
