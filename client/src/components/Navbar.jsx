import { useEffect, useRef, useState } from 'react';

export function FacetGlassMark({ size = 18 }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-[4px] bg-[#e2e2e8] shrink-0"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span
        className="rounded-[1.5px] bg-[#141418]"
        style={{ width: Math.max(5, Math.round(size * 0.34)), height: Math.max(5, Math.round(size * 0.34)) }}
      />
    </span>
  );
}

export default function Navbar({
  screen,
  theme = 'dark',
  onToggleTheme,
  user,
  health,
  sidebarOpen,
  historyCount = 0,
  onToggleSidebar,
  onToggleMobileSidebar,
  onNavigate,
  onOpenJaipurDemo,
  onOpenScoringModal,
  onLogout,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const headerRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (headerRef.current && !headerRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const stageItems = [
    ['search', 'Search'],
    ['plan', 'Plan'],
    ['scanning', 'Scan'],
    ['results', 'Results'],
  ];

  const showStageStepper = ['search', 'plan', 'scanning', 'results'].includes(screen);

  return (
    <header ref={headerRef} className="w-full sticky top-0 z-[700] px-3 sm:px-5 pt-3">
      <div className="max-w-[1480px] mx-auto glass-slab rounded-[16px] px-4 sm:px-5 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setProfileOpen(false);
              onNavigate('landing');
            }}
            className="flex items-center gap-2.5 cursor-pointer text-left shrink-0"
          >
            <FacetGlassMark size={18} />
            <span className="text-[14px] font-medium tracking-tight text-white/95">
              Where to Open
            </span>
          </button>

          {showStageStepper && (
            <nav className="hidden xl:flex items-center gap-1 text-[11.5px] pl-2 border-l border-white/[0.08]">
              {stageItems.map(([key, label]) => (
                <span
                  key={key}
                  className={`px-2.5 py-1 rounded-md transition ${screen === key
                      ? 'bg-white/[0.12] text-white font-medium border border-white/[0.14]'
                      : 'text-white/45'
                    }`}
                >
                  {label}
                </span>
              ))}
            </nav>
          )}
        </div>

        <div className="hidden md:flex items-center gap-3 text-[13px]">
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className={`transition cursor-pointer px-2 py-1 rounded-md ${screen === 'search' ? 'text-white font-medium bg-white/[0.06]' : 'text-white/65 hover:text-white'
              }`}
          >
            New scan
          </button>
          <button
            type="button"
            onClick={onOpenJaipurDemo}
            className="text-white/65 hover:text-[#36d67e] transition cursor-pointer px-2 py-1 rounded-md"
          >
            Jaipur Demo
          </button>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-pressed={theme === 'light'}
              title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-xs text-white/80 hover:text-white transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">
                {theme === 'light' ? 'dark_mode' : 'light_mode'}
              </span>
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-expanded={sidebarOpen}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition cursor-pointer ${sidebarOpen
                ? 'bg-white/[0.12] border-white/[0.2] text-white'
                : 'bg-white/[0.04] border-white/[0.1] text-white/75 hover:text-white'
              }`}
          >
            <span className="material-symbols-outlined text-[15px]">bookmarks</span>
            <span>Workspace</span>
            {historyCount > 0 && (
              <span className="font-mono text-[10.5px] text-white/50">({historyCount})</span>
            )}
          </button>

          {/* Unified Account & Diagnostics Menu */}
          <div className="relative">
            <button
              type="button"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((o) => !o)}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-xs text-white/85 cursor-pointer"
            >
              <span className="w-5 h-5 rounded bg-white/15 text-[10px] font-semibold flex items-center justify-center uppercase">
                {user?.name?.slice(0, 1) || 'G'}
              </span>
              <span className="max-w-[100px] truncate">{user ? user.name : 'Account'}</span>
              <span className="material-symbols-outlined text-[14px] text-white/50">expand_more</span>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-72 glass-slab rounded-xl p-3 space-y-2.5 z-[800] text-xs">
                {user ? (
                  <div className="space-y-2 border-b border-white/[0.08] pb-2.5">
                    <div>
                      <div className="font-medium text-white">{user.name}</div>
                      {user.email && <div className="text-[11px] text-white/45 truncate">{user.email}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogout();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-white/85 cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 border-b border-white/[0.08] pb-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate('login');
                      }}
                      className="py-1.5 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-white cursor-pointer"
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate('register');
                      }}
                      className="studio-pill py-1.5 text-xs cursor-pointer"
                    >
                      Open studio
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    onOpenScoringModal();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] text-white/80 cursor-pointer"
                >
                  Scoring methodology
                </button>

                <details className="rounded-lg bg-[#09090c] border border-white/[0.08] p-2">
                  <summary className="cursor-pointer font-medium text-white/75">
                    Diagnostics &amp; API usage
                  </summary>
                  {health ? (
                    <dl className="mt-2 space-y-1 text-[11px] text-white/55">
                      <div className="flex justify-between">
                        <dt>Status</dt>
                        <dd className="text-[#36d67e]">{health.demoMode ? 'Demo cache' : 'Live ready'}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt>Credits spent</dt>
                        <dd className="font-mono text-white/85">{health.creditsSpent} cr</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt>Cache hits</dt>
                        <dd className="font-mono text-white/85">{health.cacheHits}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-rose-300">API offline.</p>
                  )}
                </details>
              </div>
            )}
          </div>
        </div>

        <div className="md:hidden flex items-center gap-2">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-pressed={theme === 'light'}
              aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              className="w-8 h-8 rounded-md border border-white/15 bg-white/5 flex items-center justify-center text-white/85 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">
                {theme === 'light' ? 'dark_mode' : 'light_mode'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMobileSidebar}
            title="Workspace & history"
            className="px-2.5 py-1 rounded-md border border-white/15 bg-white/5 text-xs text-white/80 cursor-pointer"
          >
            Workspace {historyCount > 0 ? `(${historyCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label="Toggle menu"
            className="w-9 h-8 rounded-md border border-white/15 bg-white/5 flex items-center justify-center text-white cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">
              {mobileOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden mt-2 glass-slab p-3 space-y-2 text-xs">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onNavigate('search');
              }}
              className="px-3 py-1.5 rounded-md bg-white/[0.06] text-white cursor-pointer"
            >
              New scan
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenJaipurDemo();
              }}
              className="px-3 py-1.5 rounded-md bg-white/[0.06] text-[#36d67e] cursor-pointer"
            >
              Jaipur Demo
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenScoringModal();
              }}
              className="px-3 py-1.5 rounded-md bg-white/[0.06] text-white/75 cursor-pointer"
            >
              Scoring Model
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onLogout();
                }}
                className="px-3 py-1.5 rounded-md bg-white/[0.06] text-rose-300 cursor-pointer"
              >
                Sign out ({user.name})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onNavigate('login');
                }}
                className="px-3 py-1.5 rounded-md bg-white/[0.06] text-white cursor-pointer"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
