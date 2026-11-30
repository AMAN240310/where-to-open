export default function ScanProgress({ scanJob, onCancel, onRetry }) {
  const progress = scanJob?.progress || {
    completedZones: 0,
    totalZones: 9,
    completedCalls: 0,
    maxCalls: 45,
    creditsSpent: 0,
  };
  const zones = scanJob?.partialZones || [];
  const gridSize = scanJob?.plan?.gridSize || Math.round(Math.sqrt(zones.length || 9)) || 3;
  const pct =
    progress.totalZones > 0
      ? Math.round((progress.completedZones / progress.totalZones) * 100)
      : 0;

  return (
    <div className="max-w-4xl mx-auto bg-[#0e1118]/90 backdrop-blur-2xl rounded-2xl border border-white/[0.1] shadow-2xl p-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-wider font-semibold text-[#00f090] mb-1">
            <span className="w-2 h-2 rounded-full bg-[#00f090] animate-ping" />
            Executing GeoMatrix Scan
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">
            Scanning <span className="capitalize">{scanJob?.plan?.businessType}</span> in{' '}
            {scanJob?.plan?.city}
          </h2>
          <p className="text-xs text-gray-400 mt-1 font-mono">
            {progress.completedZones} of {progress.totalZones} zones scanned ·{' '}
            {progress.completedCalls} API steps · {progress.creditsSpent} credits spent
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-gray-300 hover:text-white cursor-pointer transition"
        >
          Back to Plan
        </button>
      </div>

      <div className="w-full h-2.5 bg-white/[0.08] rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 to-[#00f090] shadow-[0_0_12px_rgba(0,240,144,0.6)] transition-all duration-300"
          style={{ width: `${Math.max(6, pct)}%` }}
        />
      </div>

      {scanJob?.status === 'failed' && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-rose-200">Scan interrupted</div>
            <div className="text-xs text-rose-300 mt-0.5">{scanJob.error}</div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 cursor-pointer"
          >
            Retry Scan
          </button>
        </div>
      )}

      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
      >
        {zones.length === 0
          ? Array.from({ length: gridSize * gridSize }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl border border-white/[0.08] bg-white/[0.04] animate-pulse p-3"
              />
            ))
          : zones.map((zone) => {
              const filled =
                zone.competitorCount > 0 ||
                Object.values(zone.anchorCounts || {}).some((v) => v > 0);
              return (
                <div
                  key={zone.id}
                  className={`rounded-xl border p-3.5 transition ${
                    filled
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-white/[0.03] animate-pulse'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-white truncate">
                      {zone.name}
                    </span>
                    <span className="text-[10px] font-mono text-gray-400">{zone.id}</span>
                  </div>
                  {filled ? (
                    <div className="mt-2 space-y-0.5 text-xs text-gray-300 font-mono">
                      <div>{zone.competitorCount} competitors</div>
                      <div className="text-[#00f090]">
                        {zone.totalReviews.toLocaleString('en-IN')} reviews
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-1.5">
                      <div className="h-2.5 w-20 bg-white/10 rounded" />
                      <div className="h-2.5 w-14 bg-white/10 rounded" />
                    </div>
                  )}
                </div>
              );
            })}
      </div>
    </div>
  );
}
