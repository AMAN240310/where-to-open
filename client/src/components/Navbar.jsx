import { useState } from 'react';

export default function Navbar({
  screen,
  user,
  health,
  onNavigate,
  onOpenJaipurDemo,
  onOpenScoringModal,
  onLogout,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const stageItems = [
    ['search', '1. Search'],
    ['plan', '2. Plan'],
    ['scanning', '3. Scan'],
    ['results', '4. Map & Shortlist'],
  ];

  const showStageStepper = ['search', 'plan', 'scanning', 'results'].includes(screen);

  return (
    <header className="w-full border-b border-white/[0.08] bg-[#07090e]/80 backdrop-blur-xl sticky top-0 z-[700]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNavigate('landing');
            }}
            className="flex items-center gap-2.5 group cursor-pointer text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-violet-600 via-indigo-500 to-[#00f090] p-[1px] shadow-lg shadow-violet-600/25 group-hover:scale-105 transition-transform">
              <div className="w-full h-full bg-[#090b11] rounded-[11px] flex items-center justify-center">
                <span className="material-symbols-outlined text-[17px] text-[#00f090]">
                  explore
                </span>
              </div>
            </div>
            <span className="text-[18px] font-extrabold tracking-tight text-white flex items-baseline">
              Where to Open
              <span className="text-[#9d72ff] ml-0.5 text-xs font-semibold">.ai</span>
            </span>
          </button>

          {health ? (
            <div className="hidden lg:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/45 border border-emerald-500/25 text-emerald-300 text-[11px] font-semibold tracking-wide">
              <span className="w-2 h-2 rounded-full bg-[#00f090] animate-pulse shadow-[0_0_8px_#00f090]" />
              <span>
                {health.demoMode ? 'DEMO CACHE ACTIVE' : 'LIVE SCAN ENGINES NOMINAL'}
              </span>
              <span className="text-emerald-500/50">·</span>
              <span className="font-mono text-gray-300">
                {health.creditsSpent} cr · {health.cacheHits} hits
              </span>
            </div>
          ) : (
            <div className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-950/50 border border-rose-500/30 text-rose-300 text-[11px] font-semibold">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              API Offline
            </div>
          )}
        </div>

        {showStageStepper && (
          <nav className="hidden xl:flex items-center gap-1 text-[11.5px]">
            {stageItems.map(([key, label]) => (
              <span
                key={key}
                className={`px-2.5 py-1 rounded-full font-medium transition ${
                  screen === key
                    ? 'bg-emerald-500/15 text-[#00f090] border border-emerald-500/35 font-semibold shadow-[0_0_12px_rgba(0,240,144,0.14)]'
                    : 'text-gray-400'
                }`}
              >
                {label}
              </span>
            ))}
          </nav>
        )}

        <div className="hidden md:flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className={`text-xs font-medium px-2.5 py-1.5 rounded-full transition cursor-pointer ${
              screen === 'search'
                ? 'text-white bg-white/10'
                : 'text-gray-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            Scanner
          </button>
          <button
            type="button"
            onClick={onOpenScoringModal}
            className="text-xs font-medium text-gray-300 hover:text-white px-2.5 py-1.5 rounded-full hover:bg-white/[0.06] transition cursor-pointer"
          >
            Scoring Model
          </button>
          <button
            type="button"
            onClick={onOpenJaipurDemo}
            className="text-xs font-medium text-gray-300 hover:text-[#00f090] px-2.5 py-1.5 rounded-full hover:bg-white/[0.06] transition cursor-pointer"
          >
            Jaipur Demo
          </button>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/12 border border-violet-500/30 text-violet-200 text-xs font-medium">
            <span className="material-symbols-outlined text-[15px] text-violet-400">all_inclusive</span>
            <span>Unlimited Access</span>
          </div>

          {user ? (
            <div className="flex items-center gap-2 pl-1">
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs">
                <span className="w-5 h-5 rounded-full bg-gradient-to-tr from-violet-600 to-[#00f090] text-[10px] font-bold text-white flex items-center justify-center uppercase">
                  {user.name?.slice(0, 1) || 'U'}
                </span>
                <span className="font-semibold text-white max-w-[110px] truncate">
                  {user.name}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="text-xs font-medium text-gray-300 hover:text-white px-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.12] transition cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="text-xs font-medium text-gray-200 hover:text-white px-3.5 py-1.5 rounded-full bg-[#18181c] hover:bg-[#23232b] border border-white/[0.12] transition cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white hover:bg-gray-100 text-[#050505] px-3.5 py-1.5 rounded-full transition cursor-pointer shadow-sm"
              >
                <span>Start Free</span>
                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((o) => !o)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          className="md:hidden w-10 h-9 rounded-full bg-[#18181c] border border-white/[0.12] flex items-center justify-center text-gray-200 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[20px]">
            {mobileOpen ? 'close' : 'menu'}
          </span>
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-white/[0.08] bg-[#0a0c12]/95 backdrop-blur-2xl px-4 py-3 space-y-2">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNavigate('search');
            }}
            className="w-full text-left px-3 py-2 rounded-xl text-sm text-gray-200 hover:bg-white/[0.06] cursor-pointer"
          >
            Location Scanner
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenJaipurDemo();
            }}
            className="w-full text-left px-3 py-2 rounded-xl text-sm text-gray-200 hover:bg-white/[0.06] cursor-pointer"
          >
            Explore Jaipur Demo (0 cr)
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenScoringModal();
            }}
            className="w-full text-left px-3 py-2 rounded-xl text-sm text-gray-200 hover:bg-white/[0.06] cursor-pointer"
          >
            Scoring Model
          </button>
          <div className="border-t border-white/[0.08] pt-2 flex items-center justify-between gap-2">
            {user ? (
              <>
                <span className="text-xs text-gray-300 font-medium truncate">
                  Signed in as <strong className="text-white">{user.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 text-xs font-semibold text-white cursor-pointer"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigate('login');
                  }}
                  className="flex-1 py-2 rounded-full bg-white/10 text-xs font-semibold text-white cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigate('register');
                  }}
                  className="flex-1 py-2 rounded-full bg-white text-xs font-bold text-[#050505] cursor-pointer"
                >
                  Start for Free
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
