import { useEffect, useRef, useState } from 'react';
import PlanEditor from './components/PlanEditor.jsx';
import ResultsView from './components/ResultsView.jsx';
import ScanProgress from './components/ScanProgress.jsx';
import SearchForm from './components/SearchForm.jsx';
import { buildDraftPlan, CONTRACT_BUNDLE } from './data/fixtures.js';

export default function App() {
  const [screen, setScreen] = useState('search');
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
  const [bannerError, setBannerError] = useState('');
  const pollRef = useRef(null);

  function refreshHealth() {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }

  useEffect(() => {
    refreshHealth();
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

  async function handleSearchContinue(searchInput) {
    setBannerError('');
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
      refreshHealth();
    } catch (err) {
      setBannerError(`${err.message} (loaded local template instead)`);
      setPlan(buildDraftPlan(searchInput));
      setScreen('plan');
    } finally {
      setIsSubmitting(false);
    }
  }

  function loadContractBundle(bundle) {
    stopPolling();
    setBannerError('');
    setCurrentScanId(null);
    setPlan(bundle.plan);
    setRawZones(bundle.zones);
    setPlaces(bundle.places);
    setInsightsByZone(bundle.insightsByZone || {});
    setCostsByZone(bundle.costsByZone || {});
    setSelectedZoneId(bundle.zones?.[0]?.id || null);
    setScreen('results');
  }

  async function startBackendScan(scanPlan) {
    stopPolling();
    setBannerError('');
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
            refreshHealth();
            if (!job.insightsByZone || Object.keys(job.insightsByZone).length === 0) {
              handleRunDeepCheck(started.scanId, { silent: true });
            }
            if (!job.costsByZone || Object.keys(job.costsByZone).length === 0) {
              handleRunCosts(started.scanId, { silent: true });
            }
          } else if (job.status === 'failed') {
            stopPolling();
            refreshHealth();
          }
        } catch (err) {
          stopPolling();
          setBannerError(err.message);
        }
      };

      await poll();
      pollRef.current = setInterval(poll, 900);
    } catch (err) {
      setBannerError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRunDeepCheck(overrideScanId, { silent = false } = {}) {
    const targetScanId =
      typeof overrideScanId === 'string' ? overrideScanId : currentScanId;
    if (!targetScanId) return;
    if (!silent) setBannerError('');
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
      if (!silent && data.warnings?.length) {
        setBannerError(`Deep check completed with warnings: ${data.warnings[0]}`);
      }
      refreshHealth();
    } catch (err) {
      if (!silent) setBannerError(err.message);
    } finally {
      setIsDeepChecking(false);
    }
  }

  async function handleRunCosts(overrideScanId, { silent = false } = {}) {
    const targetScanId =
      typeof overrideScanId === 'string' ? overrideScanId : currentScanId;
    if (!targetScanId) return;
    if (!silent) setBannerError('');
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
      if (!silent && data.warnings?.length) {
        setBannerError(`Cost lookup completed with warnings: ${data.warnings[0]}`);
      }
      refreshHealth();
    } catch (err) {
      if (!silent) setBannerError(err.message);
    } finally {
      setIsCostLoading(false);
    }
  }

  async function handleSubdivideZone(zoneId) {
    if (!currentScanId || !zoneId) return;
    setBannerError('');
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
      refreshHealth();
    } catch (err) {
      setBannerError(err.message);
    } finally {
      setIsSubdividing(false);
    }
  }

  async function handleSelectDemo(preset) {
    if (preset.mode === 'offline-contract') {
      loadContractBundle(preset.bundle);
    } else if (preset.mode === 'server-demo-snapshot') {
      setBannerError('');
      setIsSubmitting(true);
      try {
        const res = await fetch('/api/demo');
        if (!res.ok) throw new Error('Snapshot unavailable');
        const snapshot = await res.json();
        loadContractBundle(snapshot);
      } catch {
        loadContractBundle(preset.fallbackBundle);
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

  return (
    <div className="min-h-screen flex flex-col bg-slate-100/70 text-slate-900">
      <header className="bg-white border-b border-slate-200/80 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              stopPolling();
              setSelectedZoneId(null);
              setScreen('search');
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <span className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center font-bold text-sm shadow-xs">
              W
            </span>
            <div>
              <div className="font-bold text-slate-900 leading-none">Where to Open</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Find the best spot. Grow smarter.
              </div>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-1.5 text-xs">
            {[
              ['search', '1. Search'],
              ['plan', '2. Plan'],
              ['scanning', '3. Scan'],
              ['results', '4. Map & Shortlist'],
            ].map(([key, label]) => (
              <span
                key={key}
                className={`px-2.5 py-1 rounded-full font-medium ${
                  screen === key
                    ? 'bg-teal-50 text-teal-800 border border-teal-200 font-semibold'
                    : 'text-slate-400'
                }`}
              >
                {label}
              </span>
            ))}
          </nav>

          <div className="flex items-center gap-2 text-xs">
            {health ? (
              <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-mono">
                {health.demoMode ? 'DEMO' : 'LIVE'} · {health.creditsSpent} cr · {health.cacheHits}{' '}
                hits
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700">
                API offline
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {bannerError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-800 flex justify-between items-center">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError('')}
              className="text-xs font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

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
            onPreviewContracts={() => loadContractBundle(CONTRACT_BUNDLE)}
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
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-3 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-semibold text-slate-700">
            Decision support, not a guarantee.
          </span>
          <span>
            Public Google Maps &amp; OpenStreetMap data only · Demand anchors are proxies.
          </span>
        </div>
      </footer>
    </div>
  );
}
