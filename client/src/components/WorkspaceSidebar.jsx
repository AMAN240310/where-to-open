function formatRelTime(iso) {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export default function WorkspaceSidebar({
  isOpen,
  mobileOpen,
  onCloseMobile,
  screen,
  user,
  health,
  hasZones,
  hasPlan,
  history = [],
  bookmarks = [],
  onNavigate,
  onOpenJaipurDemo,
  onOpenScoringModal,
  onLoadHistoryEntry,
  onDeleteHistoryEntry,
  onClearHistory,
  onSelectBookmarkedZone,
  onLogout,
}) {
  const navItems = [
    { id: 'landing', label: 'Glass Hero Stage', icon: 'dashboard', enabled: true },
    { id: 'search', label: 'New City Scan', icon: 'travel_explore', enabled: true },
    { id: 'plan', label: 'Search Plan', icon: 'tune', enabled: hasPlan },
    { id: 'results', label: 'Map & Shortlist', icon: 'map', enabled: hasZones },
  ];

  const innerContent = (
    <div className="h-full flex flex-col justify-between p-4 gap-5 overflow-y-auto">
      <div className="space-y-5">
        {/* Account Glass Subslab */}
        <div className="glass-subslab p-3.5 space-y-2.5">
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md bg-[#e6e6eb] flex items-center justify-center text-xs font-semibold text-[#050507] shrink-0 uppercase">
                  {user.name?.slice(0, 1) || 'U'}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">{user.name}</div>
                  <div className="text-[10.5px] text-white/45 truncate">
                    Unlimited · {user.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                className="text-white/45 hover:text-rose-300 p-1 rounded-md hover:bg-white/[0.06] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">logout</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white/90">Guest Session</span>
                <span className="text-[10px] tracking-wider uppercase text-[#b9abff]">
                  Local Storage
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile?.();
                    onNavigate('login');
                  }}
                  className="flex-1 py-1.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] font-medium text-white/80 cursor-pointer"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile?.();
                    onNavigate('register');
                  }}
                  className="studio-pill flex-1 py-1.5 text-[11px] cursor-pointer"
                >
                  Join
                </button>
              </div>
            </div>
          )}

          {health && (
            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between text-[10px] text-white/45 font-mono">
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#36d67e]" />
                {health.demoMode ? 'DEMO' : 'LIVE'}
              </span>
              <span>
                {health.creditsSpent} cr · {health.cacheHits} hits
              </span>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <div className="space-y-1">
          <div className="px-2 text-[10px] font-medium uppercase tracking-[0.18em] text-white/35 mb-1.5">
            Workspace
          </div>
          {navItems.map((item) => {
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={!item.enabled}
                onClick={() => {
                  onCloseMobile?.();
                  onNavigate(item.id);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs transition ${
                  !item.enabled
                    ? 'opacity-35 cursor-not-allowed text-white/40'
                    : active
                      ? 'bg-white/[0.1] text-white font-medium border border-white/[0.16] cursor-pointer'
                      : 'text-white/60 hover:text-white hover:bg-white/[0.05] cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={`material-symbols-outlined text-[16px] ${
                      active ? 'text-[#b9abff]' : ''
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-[#36d67e]" />}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenJaipurDemo();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-[#36d67e] hover:bg-white/[0.05] transition cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">bolt</span>
            <span>Load Jaipur Demo</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenScoringModal();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-white/60 hover:text-white hover:bg-white/[0.05] transition cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">analytics</span>
            <span>Scoring Terms</span>
          </button>
        </div>

        {/* Saved Shortlist */}
        <div className="space-y-2">
          <div className="px-2 text-[10px] font-medium uppercase tracking-[0.18em] text-white/35">
            Saved neighborhoods ({bookmarks.length})
          </div>
          {bookmarks.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-white/40">
              No saved neighborhoods yet.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {bookmarks.map((b) => (
                <button
                  key={b.bookmarkId}
                  type="button"
                  onClick={() => {
                    onCloseMobile?.();
                    onSelectBookmarkedZone?.(b);
                  }}
                  className="w-full text-left px-3 py-2 glass-subslab hover:border-[#b9abff]/45 transition cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">{b.zoneName}</div>
                    <div className="text-[10px] text-white/45 capitalize truncate">
                      {b.businessType} · {b.city}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-white/[0.08] text-[#b9abff] shrink-0">
                    {b.score}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scan History */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-white/35">
              History ({history.length})
            </span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-[10px] text-rose-300/70 hover:text-rose-300 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="px-3 py-2.5 glass-subslab text-[11px] text-white/45">
              Completed scans &amp; snapshots appear here automatically.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="group glass-subslab hover:border-[#b9abff]/40 p-2.5 transition space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMobile?.();
                        onLoadHistoryEntry?.(item);
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-xs font-medium text-white capitalize truncate group-hover:text-[#b9abff] transition">
                        {item.businessType} · {item.city}
                      </div>
                      <div className="text-[10.5px] text-white/50 truncate mt-0.5">
                        #1 {item.topZoneName}{' '}
                        {item.topZoneScore !== null ? `(${item.topZoneScore})` : ''} ·{' '}
                        {item.zoneCount} zones
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryEntry?.(item.id)}
                      aria-label={`Remove ${item.city} scan`}
                      className="text-white/35 hover:text-rose-400 p-0.5 cursor-pointer shrink-0"
                    >
                      <span className="material-symbols-outlined text-[14px]">close</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-white/40">
                    <span>{formatRelTime(item.savedAt)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMobile?.();
                        onLoadHistoryEntry?.(item);
                      }}
                      className="text-[#36d67e] font-medium hover:underline cursor-pointer"
                    >
                      Load →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="pt-3 border-t border-white/[0.08] text-[10px] text-white/35">
        Decision support · Public Maps &amp; OSM data
      </div>
    </div>
  );

  return (
    <>
      {isOpen && (
        <aside className="hidden lg:block w-72 shrink-0 pl-3 sm:pl-5 py-4 sticky top-16 self-start max-h-[calc(100vh-4rem)] z-[500]">
          <div className="glass-slab h-[calc(100vh-6rem)] overflow-hidden">{innerContent}</div>
        </aside>
      )}

      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[850] bg-black/75 backdrop-blur-sm flex"
          onClick={onCloseMobile}
        >
          <aside
            className="w-80 max-w-[85vw] h-full glass-slab rounded-none border-y-0 border-l-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08]">
              <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#b9abff]">
                History &amp; Bookmarks
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                className="text-white/50 hover:text-white cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">{innerContent}</div>
          </aside>
        </div>
      )}
    </>
  );
}
