import { useCallback, useEffect, useRef, useState } from 'react';
import AuthPages from './components/AuthPages.jsx';
import LandingHero from './components/LandingHero.jsx';
import Navbar from './components/Navbar.jsx';
import PlanEditor from './components/PlanEditor.jsx';
import ResultsView from './components/ResultsView.jsx';
import ScanProgress from './components/ScanProgress.jsx';
import SearchForm from './components/SearchForm.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import { buildDraftPlan, CONTRACT_BUNDLE, DEMO_PRESETS } from './data/fixtures.js';

export default function App() {
  const [screen, setScreen] = useState('landing');
  const [user, setUser] = useState(null);
  const [health, setHealth] = useState(null);
  const [plan, setPlan] = useState(CONTRACT_BUNDLE.plan);
  const [scanJob, setScanJob] = useState(null);
  const [rawZones, setRawZones] = useState([]);
  const [places, setPlaces] = useState([]);
  const [insightsByZone, setInsightsByZone] = useState({});
  const [costsByZone, setCostsByZone] = useState({});
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [currentScanId, setCurrentScanId] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeepChecking, setIsDeepChecking] = useState(false);
  const [isCostLoading, setIsCostLoading] = useState(false);
  const [isSubdividing, setIsSubdividing] = useState(false);
  const [showScoringModal, setShowScoringModal] = useState(false);
  const [toasts, setToasts] = useState([]);
  const pollRef = useRef(null);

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

  function loadContractBundle(bundle) {
    stopPolling();
    setCurrentScanId(null);
    setPlan(bundle.plan);
    setRawZones(bundle.zones);
    setPlaces(bundle.places);
    setInsightsByZone(bundle.insightsByZone || {});
    setCostsByZone(bundle.costsByZone || {});
    setSelectedZoneId(bundle.zones?.[0]?.id || null);
    setScreen('results');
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

  async function handleRunCosts(overrideScanId, { silent = false } = {}) {
    const targetScanId =
      typeof overrideScanId === 'string' ? overrideScanId : currentScanId;
    if (!targetScanId) return;
    setIsCostLoading(true);
    try {
      const res = await fetch('/api/costs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId: targetScanId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Cost lookup failed');
      }
      setCostsByZone(data.costsByZone || {});
      if (!silent) {
        addToast({
          type: data.warnings?.length ? 'warning' : 'success',
          title: 'Rent Lookup Ready',
          message: data.warnings?.length
            ? data.warnings[0]
            : 'Commercial rent benchmarks loaded for Top 3 zones.',
        });
      }
      refreshHealth();
    } catch (err) {
      if (!silent) {
        addToast({ type: 'error', title: 'Cost Lookup Failed', message: err.message });
      }
    } finally {
      setIsCostLoading(false);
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
            addToast({
              type: 'success',
              title: 'Zone Scan Complete',
              message: `Ranked ${job.finalZones?.length || 0} zones with ${job.places?.length || 0} competitors.`,
            });
            refreshHealth();
            if (!job.insightsByZone || Object.keys(job.insightsByZone).length === 0) {
              handleRunDeepCheck(started.scanId, { silent: true });
            }
            if (!job.costsByZone || Object.keys(job.costsByZone).length === 0) {
              handleRunCosts(started.scanId, { silent: true });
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

  const scoringModal = showScoringModal && (
    <div
      className="fixed inset-0 z-[950] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setShowScoringModal(false)}
    >
      <div
        className="max-w-lg w-full bg-[#0e1118] border border-white/[0.14] rounded-2xl p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[#00f090]">analytics</span>
            <h3 className="text-base font-bold text-white">Scoring Model Methodology</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowScoringModal(false)}
            className="text-gray-400 hover:text-white cursor-pointer"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="space-y-2.5 text-xs text-gray-300 leading-relaxed">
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
            into Go / Maybe / Avoid thirds. Zones with near-zero demand anchors are automatically
            marked <strong className="text-rose-400">Avoid</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowScoringModal(false)}
          className="w-full py-2.5 rounded-full bg-white text-[#050505] text-xs font-bold cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>
  );

  if (screen === 'landing') {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        {scoringModal}
        <LandingHero
          user={user}
          onStartScanner={() => setScreen('search')}
          onExploreJaipurDemo={handleOpenJaipurDemo}
          onNavigate={(next) => setScreen(next)}
          onLogout={handleLogout}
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
    <div className="relative min-h-screen flex flex-col bg-[#040507] text-gray-100 overflow-x-hidden">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      {scoringModal}

      {/* Ambient Globe Grid & Glows */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 bg-grid-globe opacity-55" />
        <div
          className="absolute -top-32 left-[14%] w-[680px] h-[680px] rounded-full blur-3xl opacity-45"
          style={{
            background:
              'radial-gradient(circle, rgba(138,75,255,0.22) 0%, rgba(30,20,60,0.06) 50%, transparent 72%)',
          }}
        />
        <div
          className="absolute bottom-0 right-[6%] w-[560px] h-[560px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              'radial-gradient(circle, rgba(0,240,144,0.14) 0%, rgba(10,50,40,0.04) 50%, transparent 74%)',
          }}
        />
      </div>

      <Navbar
        screen={screen}
        user={user}
        health={health}
        onNavigate={(next) => {
          stopPolling();
          setScreen(next);
        }}
        onOpenJaipurDemo={handleOpenJaipurDemo}
        onOpenScoringModal={() => setShowScoringModal(true)}
        onLogout={handleLogout}
      />

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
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
            costsByZone={costsByZone}
            selectedZoneId={selectedZoneId}
            canDeepCheck={Boolean(currentScanId)}
            scanId={currentScanId}
            isDeepChecking={isDeepChecking}
            isCostLoading={isCostLoading}
            isSubdividing={isSubdividing}
            onRunDeepCheck={handleRunDeepCheck}
            onRunCosts={handleRunCosts}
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

      <footer className="relative z-10 border-t border-white/[0.08] bg-[#050609]/85 backdrop-blur-md py-4 px-4 sm:px-6 mt-8">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <span className="font-semibold text-gray-300">
            © 2026 Where to Open.ai — Decision support, not a guarantee.
          </span>
          <span>
            Public Google Maps &amp; OpenStreetMap data only · Demand anchors are proxies.
          </span>
        </div>
      </footer>
    </div>
  );
}
