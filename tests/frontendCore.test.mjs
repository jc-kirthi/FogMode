import test from 'node:test';
import assert from 'node:assert/strict';

import { NAV_LABELS, UI_COPY } from '../src/i18n/translations.ts';
import {
  formatCacheAge,
  getLastActiveJourneyId,
  loadJourneyOfflineSnapshot,
  saveJourneyOfflineSnapshot,
} from '../src/lib/offlineCache.ts';
import { getTimeBasedTheme } from '../src/lib/atmosphere.ts';
import {
  canStartRequest,
  classifyApiFailure,
  shouldPollArmedJourney,
  shouldSyncEditFields,
} from '../src/lib/uiState.ts';

function installMockStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      store.set(key, String(val));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

test('translations cover all 10 navigation sections in both English and Hindi', () => {
  const enKeys = Object.keys(NAV_LABELS.en);
  const hiKeys = Object.keys(NAV_LABELS.hi);
  assert.equal(enKeys.length, 10);
  assert.deepEqual(enKeys, hiKeys);

  for (const key of Object.keys(UI_COPY.en)) {
    assert.ok(UI_COPY.hi[key], `Missing Hindi translation for key: ${key}`);
  }
});

test('departure time maps to the correct atmosphere and invalid times use local time', () => {
  const departureAt = (hour, minute = 0) =>
    new Date(2026, 0, 1, hour, minute).toISOString();

  assert.equal(getTimeBasedTheme(departureAt(6, 15)), 'morning');
  assert.equal(getTimeBasedTheme(departureAt(14)), 'afternoon');
  assert.equal(getTimeBasedTheme(departureAt(17, 45)), 'evening');
  assert.equal(getTimeBasedTheme(departureAt(22, 30)), 'night');
  assert.equal(getTimeBasedTheme(departureAt(4, 59)), 'night');
  assert.equal(getTimeBasedTheme(departureAt(5)), 'morning');
  assert.equal(getTimeBasedTheme(departureAt(8)), 'afternoon');
  assert.equal(getTimeBasedTheme(departureAt(16)), 'evening');
  assert.equal(getTimeBasedTheme(departureAt(19)), 'night');
  assert.equal(getTimeBasedTheme(null, new Date(2026, 0, 1, 7)), 'morning');
  assert.equal(getTimeBasedTheme('not-a-date', new Date(2026, 0, 1, 13)), 'afternoon');
});

test('offlineCache persists and loads journey snapshot with fromOfflineCache flag', () => {
  installMockStorage();
  const sample = {
    journey: {
      journey_id: 'j-cache-01',
      title: 'Cached Winter Trip',
    },
    latest_assessment: null,
    schedule: null,
    notifications: [],
    candidates: [],
    cached_at: new Date().toISOString(),
    runtime_mode: 'local_sqlite_emulator',
  };

  saveJourneyOfflineSnapshot(sample);
  assert.equal(getLastActiveJourneyId(), 'j-cache-01');

  const loaded = loadJourneyOfflineSnapshot('j-cache-01');
  assert.ok(loaded);
  assert.equal(loaded.fromOfflineCache, true);
  assert.equal(loaded.journey.title, 'Cached Winter Trip');
  assert.match(formatCacheAge(sample.cached_at), /Stale/);
});

test('UX state helpers distinguish polling, duplicate requests and offline failures', () => {
  assert.equal(shouldPollArmedJourney(true, false), true);
  assert.equal(shouldPollArmedJourney(false, false), false);
  assert.equal(shouldPollArmedJourney(true, true), false);
  assert.equal(canStartRequest(false), true);
  assert.equal(canStartRequest(true), false);
  assert.equal(shouldSyncEditFields(false), true);
  assert.equal(shouldSyncEditFields(true), false);
  assert.match(classifyApiFailure(null, true), /offline/i);
  assert.match(classifyApiFailure(404, false), /not found/i);
  assert.match(classifyApiFailure(503, false), /temporarily unavailable/i);
});
