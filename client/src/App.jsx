import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildAppliedZoneCost } from '@where-to-open/shared/estimate.js';
import AuthPages from './components/AuthPages.jsx';
import LandingHero from './components/LandingHero.jsx';
import Navbar from './components/Navbar.jsx';
import PlanEditor from './components/PlanEditor.jsx';
import ResultsView from './components/ResultsView.jsx';
import ScanProgress from './components/ScanProgress.jsx';
import SearchForm from './components/SearchForm.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import WorkspaceSidebar from './components/WorkspaceSidebar.jsx';
import { buildDraftPlan, CONTRACT_BUNDLE, DEMO_PRESETS } from './data/fixtures.js';
import {
  clearScanHistory,
  loadBookmarkedZones,
  loadWorkspaceHistory,
  removeScanHistoryEntry,
  saveScanHistoryEntry,
  toggleBookmarkZone,
} from './utils/historyStore.js';
import { applyLookupResultIfCurrent, lookupKey } from './utils/propertyState.js';
import { applyThemeToDocument, loadStoredTheme, saveStoredTheme } from './utils/theme.js';

export default function App() {
  const [theme, setTheme] = useState(() => loadStoredTheme());
  const [screen, setScreen] = useState('landing');
  const [user, setUser] = useState(null);
  const [health, setHealth] = useState(null);
  const [plan, setPlan] = useState(CONTRACT_BUNDLE.plan);
  const [scanJob, setScanJob] = useState(null);
  const [rawZones, setRawZones] = useState([]);
  const [places, setPlaces] = useState([]);
  const [insightsByZone, setInsightsByZone] = useState({});
  const [costsByZone, setCostsByZone] = useState({});
  const [propertyLookupsByKey, setPropertyLookupsByKey] = useState({});
  const [propertyErrorsByKey, setPropertyErrorsByKey] = useState({});
  const [propertyLoadingByKey, setPropertyLoadingByKey] = useState({});
  const [transactionModeByZone, setTransactionModeByZone] = useState({});
  const [costOverridesByZone, setCostOverridesByZone] = useState({});
  const [quoteOverridesByKey, setQuoteOverridesByKey] = useState({});
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [currentScanId, setCurrentScanId] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeepChecking, setIsDeepChecking] = useState(false);
  const [isSubdividing, setIsSubdividing] = useState(false);
  const [showScoringModal, setShowScoringModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [scanHistory, setScanHistory] = useState(() => loadWorkspaceHistory(null));
  const [bookmarkedZones, setBookmarkedZones] = useState(() => loadBookmarkedZones(null));
  const [toasts, setToasts] = useState([]);
  const pollRef = useRef(null);
  const lookupSeqRef = useRef({});

  useEffect(() => {
    applyThemeToDocument(theme);
    saveStoredTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    ({ type = 'info', title = '', message = '', duration = 4500 }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
      if (duration > 0) {
        setTimeout(() => dismissToast(id), duration);
      }
    },
    [dismissToast],
  );

  function refreshHealth() {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }

  useEffect(() => {
    refreshHealth();
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((data) => setUser(data.user || null))
      .catch(() => setUser(null));

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    setScanHistory(loadWorkspaceHistory(user?.email));
    setBookmarkedZones(loadBookmarkedZones(user?.email));
  }, [user?.email]);

  function stopPolling() {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setUser(null);
    addToast({
      type: 'info',
      title: 'Signed Out',
      message: 'Your session has been cleared.',
    });
    setScreen('landing');
  }

  async function handleSearchContinue(searchInput) {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessType: searchInput.businessType,
          location: {
            city: searchInput.city,
            pincode: searchInput.pincode,
            center: searchInput.center,
            bbox: searchInput.bbox,
          },
        }),
      });
      const generated = await res.json();
      if (!res.ok) {
        throw new Error(generated.error || 'Failed to generate plan');
      }
      setPlan(generated);
      setScreen('plan');
      addToast({
        type: 'success',
        title: 'Search Plan Ready',
        message: `Prepared ${generated.competitorQueries?.length || 2} competitor queries for ${generated.city}.`,
      });
      refreshHealth();
    } catch (err) {
      addToast({
        type: 'warning',
        title: 'Using Local Plan Template',
        message: err.message,
      });
      setPlan(buildDraftPlan(searchInput));
      setScreen('plan');
    } finally {
      setIsSubmitting(false);
    }
  }

  function resetPropertyWorkspaceState() {
    setPropertyLookupsByKey({});
    setPropertyErrorsByKey({});
    setPropertyLoadingByKey({});
    setTransactionModeByZone({});
    setCostOverridesByZone({});
    setQuoteOverridesByKey({});
    lookupSeqRef.current = {};
  }

  function loadContractBundle(bundle, { skipHistorySave = false } = {}) {
    stopPolling();
    setCurrentScanId(bundle.scanId || null);
    resetPropertyWorkspaceState();
    setPlan(bundle.plan);
    setRawZones(bundle.zones);
    setPlaces(bundle.places);
    setInsightsByZone(bundle.insightsByZone || {});
    setCostsByZone(bundle.costsByZone || {});
    setSelectedZoneId(bundle.zones?.[0]?.id || null);
    setScreen('results');
    if (!skipHistorySave && bundle.zones?.length > 0) {
      setScanHistory(
        saveScanHistoryEntry(user?.email, {
          scanId: bundle.scanId || null,
          plan: bundle.plan,
          rawZones: bundle.zones,
          rankedZones: bundle.zones,
          places: bundle.places,
          insightsByZone: bundle.insightsByZone || {},
          costsByZone: bundle.costsByZone || {},
        }),
      );
    }
  }

  async function handleRunDeepCheck(overrideScanId, { silent = false } = {}) {
    const targetScanId =
      typeof overrideScanId === 'string' ? overrideScanId : currentScanId;
    if (!targetScanId) return;
    setIsDeepChecking(true);
    try {
      const res = await fetch('/api/deepcheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId: targetScanId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Deep check failed');
      }
      setInsightsByZone(data.insightsByZone || {});
      if (!silent) {
        addToast({
          type: data.warnings?.length ? 'warning' : 'success',
          title: 'Reviews Analyzed',
          message: data.warnings?.length
            ? data.warnings[0]
            : 'Top 3 zone competitor weaknesses & quotes loaded.',
        });
      }
      refreshHealth();
    } catch (err) {
      if (!silent) {
        addToast({ type: 'error', title: 'Deep Check Failed', message: err.message });
      }
    } finally {
      setIsDeepChecking(false);
    }
  }

  async function handleRunPropertyLookup({
    zoneId,
    transactionType,
    premisesType,
    customPremisesLabel,
    targetAreaSqft,
    floorPreference,
    areaBasisPreference,
  }) {
    if (!currentScanId || !zoneId) return;
    const key = lookupKey(zoneId, transactionType);
    const nextReqId = (lookupSeqRef.current[key] || 0) + 1;
    lookupSeqRef.current[key] = nextReqId;

    setPropertyLoadingByKey((prev) => ({ ...prev, [key]: true }));
    setPropertyErrorsByKey((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });

    try {
      const res = await fetch('/api/property-prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId: currentScanId,
          zoneId,
          transactionType,
          premisesType,
          customPremisesLabel,
          targetAreaSqft: Number(targetAreaSqft),
          floorPreference,
          areaBasisPreference,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Property lookup failed');
      }

      if (lookupSeqRef.current[key] !== nextReqId) return;
      setPropertyLookupsByKey((prev) => {
        const applied = applyLookupResultIfCurrent({
          requestId: nextReqId,
          key,
          latestRequestIdByKey: lookupSeqRef.current,
          result: data,
          prevLookups: prev,
        });
        return applied.lookups;
      });
      setPropertyLoadingByKey((prev) => ({ ...prev, [key]: false }));

      addToast({
        type: data.evidenceState === 'sufficient' ? 'success' : 'info',
        title: 'Comparable Properties Updated',
        message:
          data.evidenceState === 'sufficient'
            ? `Found ${data.comparableCount} comparable ${transactionType} listings in ${data.zoneName}.`
            : data.evidenceState === 'limited'
              ? `Found ${data.comparableCount} comparable listing(s) — limited evidence.`
              : `No closely matched listings found for ${data.zoneName}; quote needed.`,
      });
      refreshHealth();
    } catch (err) {
      if (lookupSeqRef.current[key] !== nextReqId) return;
      setPropertyErrorsByKey((prev) => ({ ...prev, [key]: err.message }));
      setPropertyLoadingByKey((prev) => ({ ...prev, [key]: false }));
      addToast({ type: 'error', title: 'Property Lookup Failed', message: err.message });
    }
  }

  async function startBackendScan(scanPlan) {
    stopPolling();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessType: scanPlan.businessType,
          city: scanPlan.city,
          center: scanPlan.center,
          bbox: scanPlan.bbox,
          gridSize: scanPlan.gridSize,
          competitorQueries: scanPlan.competitorQueries,
          anchors: scanPlan.anchors,
          costDefaults: scanPlan.costDefaults,
          source: scanPlan.source,
        }),
      });
      const started = await res.json();
      if (!res.ok) {
        throw new Error(started.error || 'Failed to start scan');
      }

      setPlan(started.plan || scanPlan);
      setCurrentScanId(started.scanId);
      resetPropertyWorkspaceState();
      setScanJob({
        scanId: started.scanId,
        status: started.status,
        plan: started.plan || scanPlan,
        progress: {
          completedZones: 0,
          totalZones: (scanPlan.gridSize || 3) ** 2,
          completedCalls: 0,
          maxCalls: 0,
          creditsSpent: 0,
        },
        partialZones: [],
      });
      setScreen('scanning');
      addToast({
        type: 'info',
        title: 'Scan Started',
        message: `Scanning ${(scanPlan.gridSize || 3) ** 2} zones in ${scanPlan.city}…`,
      });

      const poll = async () => {
        try {
          const job = await fetch(`/api/scan/${started.scanId}`).then((r) => r.json());
          setScanJob(job);
          if (job.status === 'completed') {
            stopPolling();
            setRawZones(job.finalZones || []);
            setPlaces(job.places || []);
            setInsightsByZone(job.insightsByZone || {});
            setCostsByZone(job.costsByZone || {});
            setSelectedZoneId(job.finalZones?.[0]?.id || null);
            setScreen('results');
            setScanHistory(
              saveScanHistoryEntry(user?.email, {
                scanId: started.scanId,
                plan: job.plan || scanPlan,
                rawZones: job.finalZones || [],
                rankedZones: job.finalZones || [],
                places: job.places || [],
                insightsByZone: job.insightsByZone || {},
                costsByZone: job.costsByZone || {},
              }),
            );
            addToast({
              type: 'success',
              title: 'Zone Scan Complete',
              message: `Ranked ${job.finalZones?.length || 0} zones with ${job.places?.length || 0} competitors.`,
            });
            refreshHealth();
            if (!job.insightsByZone || Object.keys(job.insightsByZone).length === 0) {
              handleRunDeepCheck(started.scanId, { silent: true });
            }
          } else if (job.status === 'failed') {
            stopPolling();
            addToast({
              type: 'error',
              title: 'Scan Interrupted',
              message: job.error || 'Scan failed',
            });
            refreshHealth();
          }
        } catch (err) {
          stopPolling();
          addToast({ type: 'error', title: 'Polling Error', message: err.message });
        }
      };

      await poll();
      pollRef.current = setInterval(poll, 900);
    } catch (err) {
      addToast({ type: 'error', title: 'Scan Failed', message: err.message });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubdivideZone(zoneId) {
    if (!currentScanId || !zoneId) return;
    setIsSubdividing(true);
    try {
      const res = await fetch(`/api/scan/${currentScanId}/subdivide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zoneId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Subdivision failed');
      }
      setRawZones(data.finalZones || []);
      setPlaces(data.places || []);
      if (data.subZones?.[0]?.id) {
        setSelectedZoneId(data.subZones[0].id);
      }
      addToast({
        type: 'success',
        title: 'Zone Subdivided',
        message: 'Split capped zone into 4 higher-resolution sub-zones.',
      });
      refreshHealth();
    } catch (err) {
      addToast({ type: 'error', title: 'Subdivision Failed', message: err.message });
    } finally {
      setIsSubdividing(false);
    }
  }

  async function handleSelectDemo(preset) {
    if (preset.mode === 'offline-contract') {
      loadContractBundle(preset.bundle);
      addToast({
        type: 'success',
        title: 'Demo Loaded',
        message: preset.label,
      });
    } else if (preset.mode === 'server-demo-snapshot') {
      setIsSubmitting(true);
      try {
        const res = await fetch('/api/demo');
        if (!res.ok) throw new Error('Snapshot unavailable');
        const snapshot = await res.json();
        loadContractBundle(snapshot);
        addToast({
          type: 'success',
          title: 'Jaipur Snapshot Loaded',
          message: 'Loaded full pre-cached 9-zone Jaipur scan (0 credits).',
        });
      } catch {
        loadContractBundle(preset.fallbackBundle);
        addToast({
          type: 'info',
          title: 'Offline Contract Demo Loaded',
          message: 'Loaded built-in Jaipur sample snapshot.',
        });
      } finally {
        setIsSubmitting(false);
      }
    } else if (preset.mode === 'backend-scan') {
      const nextPlan = { ...CONTRACT_BUNDLE.plan, ...preset.input };
      setPlan(nextPlan);
      startBackendScan(nextPlan);
    } else if (preset.mode === 'plan-preview') {
      setPlan(preset.plan);
      setScreen('plan');
    }
  }

  function handleOpenJaipurDemo() {
    handleSelectDemo(DEMO_PRESETS[0]);
  }

  function handleLoadHistoryEntry(entry) {
    if (!entry?.bundle) return;
    loadContractBundle(entry.bundle, { skipHistorySave: true });
    addToast({
      type: 'info',
      title: 'Loaded Saved Scan',
      message: `${entry.businessType} in ${entry.city}`,
    });
  }

  function handleDeleteHistoryEntry(historyId) {
    setScanHistory(removeScanHistoryEntry(user?.email, historyId));
  }

  function handleClearHistory() {
    setScanHistory(clearScanHistory(user?.email));
    addToast({ type: 'info', title: 'History Cleared', message: 'Removed saved scans from this device.' });
  }

  function handleToggleBookmark(zone) {
    const next = toggleBookmarkZone(user?.email, {
      zone,
      plan,
      scanId: currentScanId,
    });
    setBookmarkedZones(next);
  }

  function handleSelectBookmarkedZone(bookmark) {
    if (
      rawZones.some((z) => z.id === bookmark.zoneId) &&
      String(plan?.city || '').toLowerCase() === String(bookmark.city || '').toLowerCase()
    ) {
      setSelectedZoneId(bookmark.zoneId);
      setScreen('results');
      return;
    }
    const matchingHistory = scanHistory.find(
      (h) =>
        String(h.city || '').toLowerCase() === String(bookmark.city || '').toLowerCase() &&
        h.bundle?.zones?.some((z) => z.id === bookmark.zoneId),
    );
    if (matchingHistory) {
      loadContractBundle(matchingHistory.bundle, { skipHistorySave: true });
      setSelectedZoneId(bookmark.zoneId);
    } else {
      addToast({
        type: 'info',
        title: 'Saved Zone Reference',
        message: `${bookmark.zoneName} (${bookmark.city}) — scan history entry not loaded yet.`,
      });
    }
  }

  const scoringModal = showScoringModal && (
    <div
      className="fixed inset-0 z-[950] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setShowScoringModal(false)}
    >
      <div
        className="glass-slab max-w-lg w-full p-6 space-y-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[#b9abff]">analytics</span>
            <h3 className="text-base font-medium text-white">Scoring Model Methodology</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowScoringModal(false)}
            className="text-white/50 hover:text-white cursor-pointer"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="space-y-2.5 text-xs text-white/60 leading-relaxed">
          <p>
            <strong className="text-white">1. Demand Score (0–100):</strong> Combines rank-normalized
            nearby footfall anchors (60% default, √-scaled counts) with proven review volume (40%
            default, log-scaled).
          </p>
          <p>
            <strong className="text-white">2. Competition &amp; Quality Gap:</strong> Crowded zones
            incur up to a 50% penalty, offset by a quality-gap bonus when existing rivals are rated
            under 4.0★.
          </p>
          <p>
            <strong className="text-white">3. Verdicts &amp; Guardrails:</strong> Ranked zones split
            into Go / Maybe / Avoid thirds. Zones missing real anchor evidence are automatically
            marked <strong className="text-rose-400">Avoid</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowScoringModal(false)}
          className="studio-pill w-full py-2.5 text-xs cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>
  );

  const effectiveCostsByZone = useMemo(() => {
    const out = { ...(costsByZone || {}) };
    for (const z of rawZones || []) {
      const txMode = transactionModeByZone[z.id] || 'lease';
      const key = lookupKey(z.id, txMode);
      out[z.id] = buildAppliedZoneCost({
        zoneId: z.id,
        costDefaults: plan?.costDefaults || {},
        legacyCost: costsByZone?.[z.id] || null,
        propertyLookup: propertyLookupsByKey[key] || null,
        transactionType: txMode,
        costOverrides: costOverridesByZone[z.id] || {},
        quoteOverrides: quoteOverridesByKey[key] || {},
      });
    }
    return out;
  }, [
    rawZones,
    plan?.costDefaults,
    costsByZone,
    transactionModeByZone,
    propertyLookupsByKey,
    costOverridesByZone,
    quoteOverridesByKey,
  ]);

  const sharedSidebarProps = {
    isOpen: sidebarOpen,
    mobileOpen: mobileSidebarOpen,
    onCloseMobile: () => setMobileSidebarOpen(false),
    screen,
    user,
    health,
    hasZones: rawZones.length > 0,
    hasPlan: Boolean(plan?.city),
    history: scanHistory,
    bookmarks: bookmarkedZones,
    onNavigate: (next) => {
      stopPolling();
      setScreen(next);
    },
    onOpenJaipurDemo: handleOpenJaipurDemo,
    onOpenScoringModal: () => setShowScoringModal(true),
    onLoadHistoryEntry: handleLoadHistoryEntry,
    onDeleteHistoryEntry: handleDeleteHistoryEntry,
    onClearHistory: handleClearHistory,
    onSelectBookmarkedZone: handleSelectBookmarkedZone,
    onLogout: handleLogout,
  };

  if (screen === 'landing') {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        {scoringModal}
        {mobileSidebarOpen && <WorkspaceSidebar {...sharedSidebarProps} isOpen={false} />}
        <LandingHero
          theme={theme}
          onToggleTheme={handleToggleTheme}
          user={user}
          historyCount={scanHistory.length}
          onStartScanner={() => setScreen('search')}
          onExploreJaipurDemo={handleOpenJaipurDemo}
          onNavigate={(next) => setScreen(next)}
          onLogout={handleLogout}
          onOpenSidebar={() => setMobileSidebarOpen(true)}
        />
      </>
    );
  }

  if (screen === 'login' || screen === 'register') {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        {scoringModal}
        <AuthPages
          mode={screen}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSwitchMode={(next) => setScreen(next)}
          onBackHome={() => setScreen('landing')}
          onExploreDemo={handleOpenJaipurDemo}
          onAuthSuccess={(authedUser) => {
            setUser(authedUser);
            setScreen('search');
          }}
          onToast={addToast}
        />
      </>
    );
  }

  return (
    <div className="relative min-h-screen flex flex-col bg-facet-ambient text-white overflow-x-hidden">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      {scoringModal}

      <Navbar
        screen={screen}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        user={user}
        health={health}
        sidebarOpen={sidebarOpen}
        historyCount={scanHistory.length}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleMobileSidebar={() => setMobileSidebarOpen(true)}
        onNavigate={(next) => {
          stopPolling();
          setScreen(next);
        }}
        onOpenJaipurDemo={handleOpenJaipurDemo}
        onOpenScoringModal={() => setShowScoringModal(true)}
        onLogout={handleLogout}
      />

      <div className="relative z-10 flex-1 flex w-full max-w-[1480px] mx-auto">
        <WorkspaceSidebar {...sharedSidebarProps} />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 space-y-4">
          {screen === 'search' && (
            <SearchForm
              onContinue={handleSearchContinue}
              onSelectDemo={handleSelectDemo}
              isPlanning={isSubmitting}
            />
          )}

          {screen === 'plan' && (
            <PlanEditor
              plan={plan}
              onChange={setPlan}
              onBack={() => setScreen('search')}
              onStartScan={() => startBackendScan(plan)}
              onPreviewContracts={() => {
                loadContractBundle(CONTRACT_BUNDLE);
                addToast({
                  type: 'info',
                  title: 'Preview Loaded',
                  message: 'Loaded sample Jaipur contract results (0 credits).',
                });
              }}
              isSubmitting={isSubmitting}
            />
          )}

          {screen === 'scanning' && (
            <ScanProgress
              scanJob={scanJob}
              onCancel={() => {
                stopPolling();
                setScreen('plan');
              }}
              onRetry={() => startBackendScan(plan)}
            />
          )}

          {screen === 'results' && (
            <ResultsView
              plan={plan}
              rawZones={rawZones}
              places={places}
              insightsByZone={insightsByZone}
              costsByZone={effectiveCostsByZone}
              propertyLookupsByKey={propertyLookupsByKey}
              propertyErrorsByKey={propertyErrorsByKey}
              propertyLoadingByKey={propertyLoadingByKey}
              transactionModeByZone={transactionModeByZone}
              costOverridesByZone={costOverridesByZone}
              quoteOverridesByKey={quoteOverridesByKey}
              bookmarks={bookmarkedZones}
              onToggleBookmark={handleToggleBookmark}
              onChangeTransactionMode={(zoneId, mode) =>
                setTransactionModeByZone((prev) => ({ ...prev, [zoneId]: mode }))
              }
              onChangeCostOverrides={(zoneId, patch) =>
                setCostOverridesByZone((prev) => ({
                  ...prev,
                  [zoneId]: { ...(prev[zoneId] || {}), ...patch },
                }))
              }
              onChangeQuoteOverrides={(zoneId, mode, patch) => {
                const key = lookupKey(zoneId, mode);
                setQuoteOverridesByKey((prev) => ({
                  ...prev,
                  [key]: { ...(prev[key] || {}), ...patch },
                }));
              }}
              selectedZoneId={selectedZoneId}
              canDeepCheck={Boolean(currentScanId)}
              scanId={currentScanId}
              isDeepChecking={isDeepChecking}
              isSubdividing={isSubdividing}
              onRunDeepCheck={handleRunDeepCheck}
              onRunPropertyLookup={handleRunPropertyLookup}
              onSubdivideZone={handleSubdivideZone}
              onSelectZone={setSelectedZoneId}
              onBackToPlan={() => setScreen('plan')}
              onNewSearch={() => {
                setSelectedZoneId(null);
                setScreen('search');
              }}
              onToast={addToast}
            />
          )}
        </main>
      </div>

      <footer className="relative z-10 border-t border-white/[0.08] bg-[#050507]/90 backdrop-blur-md py-4 px-4 sm:px-6">
        <div className="max-w-[1480px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/35">
          <span className="font-medium text-white/60">
            © Where to Open Lab — Decision support, not a guarantee.
          </span>
          <span>Public Google Maps &amp; OpenStreetMap data only · Demand anchors are proxies.</span>
        </div>
      </footer>
    </div>
  );
}
