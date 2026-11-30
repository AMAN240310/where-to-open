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
    <div className="max-w-4xl mx-auto bg-white rounded-2xl border border-slate-200/80 shadow-sm p-7 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Scanning <span className="capitalize">{scanJob?.plan?.businessType}</span> in{' '}
            {scanJob?.plan?.city}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {progress.completedZones} of {progress.totalZones} zones scanned ·{' '}
            {progress.completedCalls} API steps · {progress.creditsSpent} credits spent
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          Back to Plan
        </button>
      </div>

      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-teal-700 transition-all duration-300"
          style={{ width: `${Math.max(6, pct)}%` }}
        />
      </div>

      {scanJob?.status === 'failed' && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-rose-800">Scan interrupted</div>
            <div className="text-xs text-rose-700 mt-0.5">{scanJob.error}</div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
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
                className="h-24 rounded-xl border border-slate-200 bg-slate-100 animate-pulse p-3"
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
                      ? 'border-teal-200 bg-teal-50/50'
                      : 'border-slate-200 bg-slate-50 animate-pulse'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {zone.name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{zone.id}</span>
                  </div>
                  {filled ? (
                    <div className="mt-2 space-y-0.5 text-xs text-slate-600">
                      <div>{zone.competitorCount} competitors</div>
                      <div>{zone.totalReviews.toLocaleString('en-IN')} reviews</div>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-1.5">
                      <div className="h-2.5 w-20 bg-slate-200 rounded" />
                      <div className="h-2.5 w-14 bg-slate-200 rounded" />
                    </div>
                  )}
                </div>
              );
            })}
      </div>
    </div>
  );
}
