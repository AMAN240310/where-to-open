import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearScanHistory,
  loadBookmarkedZones,
  loadWorkspaceHistory,
  removeScanHistoryEntry,
  saveScanHistoryEntry,
  toggleBookmarkZone,
} from '../src/utils/historyStore.js';

function installMockStorage() {
  const map = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
}

test('historyStore persists scan history and bookmarked zones per user cleanly', () => {
  installMockStorage();

  const saved = saveScanHistoryEntry('analyst@example.com', {
    scanId: 'scan-1',
    plan: { city: 'Jaipur', businessType: 'cafe' },
    rawZones: [{ id: 'z1', name: 'Ashok Nagar', score: 87.4, verdict: 'go' }],
    places: [],
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].city, 'Jaipur');
  assert.equal(saved[0].topZoneName, 'Ashok Nagar');
  assert.equal(saved[0].topZoneScore, 87);

  assert.equal(loadWorkspaceHistory('analyst@example.com').length, 1);
  assert.equal(loadWorkspaceHistory('other@example.com').length, 0);

  const b1 = toggleBookmarkZone('analyst@example.com', {
    zone: { id: 'z1', name: 'Ashok Nagar', score: 87.4, verdict: 'go' },
    plan: { city: 'Jaipur', businessType: 'cafe' },
    scanId: 'scan-1',
  });
  assert.equal(b1.length, 1);
  assert.equal(loadBookmarkedZones('analyst@example.com')[0].zoneId, 'z1');

  const b2 = toggleBookmarkZone('analyst@example.com', {
    zone: { id: 'z1', name: 'Ashok Nagar', score: 87.4, verdict: 'go' },
    plan: { city: 'Jaipur', businessType: 'cafe' },
  });
  assert.equal(b2.length, 0);

  const afterRemove = removeScanHistoryEntry('analyst@example.com', saved[0].id);
  assert.equal(afterRemove.length, 0);

  saveScanHistoryEntry('analyst@example.com', {
    scanId: 'scan-2',
    plan: { city: 'Pune', businessType: 'bakery' },
    rawZones: [{ id: 'z2', name: 'Koregaon Park', score: 82, verdict: 'go' }],
    places: [],
  });
  assert.equal(clearScanHistory('analyst@example.com').length, 0);
  assert.equal(loadWorkspaceHistory('analyst@example.com').length, 0);
});
