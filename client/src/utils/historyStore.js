const STORAGE_PREFIX = 'wto_workspace_v1';

function storageKey(userEmail) {
  const scope = userEmail ? String(userEmail).trim().toLowerCase() : 'guest';
  return `${STORAGE_PREFIX}:${scope}`;
}

function readState(userEmail) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { history: [], bookmarks: [] };
    }
    const raw = window.localStorage.getItem(storageKey(userEmail));
    if (!raw) return { history: [], bookmarks: [] };
    const parsed = JSON.parse(raw);
    return {
      history: Array.isArray(parsed.history) ? parsed.history : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
    };
  } catch {
    return { history: [], bookmarks: [] };
  }
}

function writeState(userEmail, state) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(storageKey(userEmail), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function loadWorkspaceHistory(userEmail) {
  return readState(userEmail).history;
}

export function loadBookmarkedZones(userEmail) {
  return readState(userEmail).bookmarks;
}

export function saveScanHistoryEntry(userEmail, entry) {
  const cur = readState(userEmail);
  const topZone = entry.rankedZones?.[0] || entry.rawZones?.[0] || null;
  const item = {
    id: entry.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toISOString(),
    scanId: entry.scanId || null,
    city: entry.plan?.city || 'Selected Area',
    businessType: entry.plan?.businessType || 'business',
    zoneCount: entry.rawZones?.length || 0,
    topZoneName: topZone?.name || 'Top Zone',
    topZoneScore: topZone ? Math.round(topZone.score) : null,
    topZoneVerdict: topZone?.verdict || 'maybe',
    bundle: {
      scanId: entry.scanId || null,
      plan: entry.plan,
      zones: entry.rawZones,
      places: entry.places || [],
      insightsByZone: entry.insightsByZone || {},
      costsByZone: entry.costsByZone || {},
    },
  };

  const filtered = cur.history.filter(
    (h) =>
      !(
        (item.scanId && h.scanId === item.scanId) ||
        (h.city === item.city &&
          h.businessType === item.businessType &&
          Math.abs(new Date(h.savedAt).getTime() - Date.now()) < 15000)
      ),
  );

  const next = {
    ...cur,
    history: [item, ...filtered].slice(0, 20),
  };
  writeState(userEmail, next);
  return next.history;
}

export function removeScanHistoryEntry(userEmail, historyId) {
  const cur = readState(userEmail);
  const next = {
    ...cur,
    history: cur.history.filter((h) => h.id !== historyId),
  };
  writeState(userEmail, next);
  return next.history;
}

export function clearScanHistory(userEmail) {
  const cur = readState(userEmail);
  const next = { ...cur, history: [] };
  writeState(userEmail, next);
  return [];
}

export function toggleBookmarkZone(userEmail, { zone, plan, scanId }) {
  if (!zone?.id) return loadBookmarkedZones(userEmail);
  const cur = readState(userEmail);
  const city = plan?.city || 'Area';
  const businessType = plan?.businessType || 'business';
  const bookmarkId = `${city.toLowerCase()}::${zone.id}`;

  const exists = cur.bookmarks.some((b) => b.bookmarkId === bookmarkId);
  const bookmarks = exists
    ? cur.bookmarks.filter((b) => b.bookmarkId !== bookmarkId)
    : [
        {
          bookmarkId,
          zoneId: zone.id,
          zoneName: zone.name,
          score: Math.round(zone.score || 0),
          verdict: zone.verdict || 'maybe',
          city,
          businessType,
          scanId: scanId || null,
          savedAt: new Date().toISOString(),
        },
        ...cur.bookmarks,
      ].slice(0, 30);

  writeState(userEmail, { ...cur, bookmarks });
  return bookmarks;
}
