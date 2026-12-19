import { describe, expect, it } from 'vitest';
import { classifyApiFailure, shouldPollArmedJourney, shouldSyncEditFields } from './uiState';

describe('RailMist UI state', () => {
  it('polls only armed online journeys', () => {
    expect(shouldPollArmedJourney(true, false)).toBe(true);
    expect(shouldPollArmedJourney(false, false)).toBe(false);
    expect(shouldPollArmedJourney(true, true)).toBe(false);
  });

  it('preserves editing fields and classifies failures', () => {
    expect(shouldSyncEditFields(true)).toBe(false);
    expect(shouldSyncEditFields(false)).toBe(true);
    expect(classifyApiFailure(401, false)).toMatch(/not authorized/i);
    expect(classifyApiFailure(null, true)).toMatch(/offline/i);
  });
});
