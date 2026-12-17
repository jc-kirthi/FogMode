import test from 'node:test';
import assert from 'node:assert/strict';

import { NAV_LABELS, UI_COPY } from '../src/i18n/translations.ts';
import {
  formatCacheAge,
  getLastActiveJourneyId,
  loadJourneyOfflineSnapshot,
  saveJourneyOfflineSnapshot,
} from '../src/lib/offlineCache.ts';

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

test('translations cover all 9 navigation sections in both English and Hindi', () => {
  const enKeys = Object.keys(NAV_LABELS.en);
  const hiKeys = Object.keys(NAV_LABELS.hi);
  assert.equal(enKeys.length, 9);
  assert.deepEqual(enKeys, hiKeys);

  for (const key of Object.keys(UI_COPY.en)) {
    assert.ok(UI_COPY.hi[key], `Missing Hindi translation for key: ${key}`);
  }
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
