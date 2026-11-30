import { useEffect, useRef, useState } from 'react';

const GLOBE_POSTER =
  'https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/82e7eb75-c65f-490a-99b5-f3d1cad54200.webp';
const GLOBE_VIDEO =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260912_104036_bd6924f6-3c8e-417e-8465-6d03c8c2e9e6.mp4';

export default function LandingHero({
  user,
  onStartScanner,
  onExploreJaipurDemo,
  onNavigate,
  onLogout,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeVideo, setActiveVideo] = useState('A');
  const videoARef = useRef(null);
  const videoBRef = useRef(null);
  const swappingRef = useRef(false);

  useEffect(() => {
    const bgA = videoARef.current;
    const bgB = videoBRef.current;
    if (!bgA || !bgB) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      try {
        bgA.pause();
        bgB.pause();
      } catch {
        // ignore
      }
      return;
    }

    const playSafe = (v) => {
      try {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // ignore autoplay block
      }
    };

    playSafe(bgA);

    const handleTimeUpdate = (currentEl, nextEl, nextKey) => {
      if (swappingRef.current || !currentEl.duration) return;
      if (currentEl.duration - currentEl.currentTime > 0.9) return;
      swappingRef.current = true;
      nextEl.currentTime = 0;
      playSafe(nextEl);
      setActiveVideo(nextKey);
      setTimeout(() => {
        try {
          currentEl.pause();
          currentEl.currentTime = 0;
        } catch {
          // ignore
        }
        swappingRef.current = false;
      }, 1000);
    };

    const onA = () => handleTimeUpdate(bgA, bgB, 'B');
    const onB = () => handleTimeUpdate(bgB, bgA, 'A');
    bgA.addEventListener('timeupdate', onA);
    bgB.addEventListener('timeupdate', onB);
    return () => {
      bgA.removeEventListener('timeupdate', onA);
      bgB.removeEventListener('timeupdate', onB);
    };
  }, []);

  return (
    <main className="relative w-full min-h-screen overflow-hidden bg-black text-white flex flex-col justify-between">
      {/* Seamless Globe Video Background */}
      <div
        aria-label="Stylised globe of Earth rendered as a purple dot matrix against a starfield"
        className="absolute inset-0 overflow-hidden pointer-events-none"
        role="img"
      >
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[max(100vw,calc(100dvh*1.6))] h-[max(62.5vw,100dvh)] bg-black">
          <video
            ref={videoARef}
            aria-hidden="true"
            autoPlay
            loop
            muted
            playsInline
            poster={GLOBE_POSTER}
            preload="auto"
            className={`absolute inset-0 w-full h-full object-cover object-[51%_8%] transition-opacity duration-900 ${
              activeVideo === 'A' ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <source src={GLOBE_VIDEO} type="video/mp4" />
          </video>
          <video
            ref={videoBRef}
            aria-hidden="true"
            loop
            muted
            playsInline
            poster={GLOBE_POSTER}
            preload="auto"
            className={`absolute inset-0 w-full h-full object-cover object-[51%_8%] transition-opacity duration-900 ${
              activeVideo === 'B' ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <source src={GLOBE_VIDEO} type="video/mp4" />
          </video>
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75" />
      </div>

      {/* Hero Top Nav */}
      <header className="relative z-20 w-full max-w-7xl mx-auto px-5 sm:px-8 h-18 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="text-xl sm:text-2xl font-extrabold tracking-tight text-white cursor-pointer flex items-baseline"
        >
          Where to Open
          <span className="text-[0.6em] opacity-70 ml-0.5 font-medium -translate-y-1.5 text-violet-300">
            .ai
          </span>
        </button>

        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-7 text-xs font-medium text-gray-200/90"
        >
          <button
            type="button"
            onClick={onStartScanner}
            className="hover:text-white transition cursor-pointer"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => onNavigate('register')}
            className="hover:text-white transition cursor-pointer"
          >
            Free Tier
          </button>
        </nav>

        <div className="hidden lg:flex items-center gap-2">
          {user ? (
            <>
              <button
                type="button"
                onClick={onStartScanner}
                className="h-8 px-3.5 rounded-full bg-[#181818] hover:bg-[#232323] text-gray-100 text-xs font-medium transition cursor-pointer border border-white/10"
              >
                {user.name} · Unlimited
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="h-8 px-3 rounded-full bg-white/10 hover:bg-white/20 text-gray-200 text-xs font-medium transition cursor-pointer"
              >
                Sign Out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="h-8 px-3.5 rounded-full bg-[#181818] hover:bg-[#232323] text-gray-200 hover:text-white text-xs font-medium transition cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="h-8 px-4 rounded-full bg-[#fdfdfd] hover:bg-white text-[#050505] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <span>Start for Free</span>
                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="Open menu"
          className="lg:hidden w-11 h-9 rounded-full bg-[#181818]/90 border border-white/10 flex items-center justify-center text-gray-100 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[20px]">
            {menuOpen ? 'close' : 'menu'}
          </span>
        </button>

        {menuOpen && (
          <div className="lg:hidden absolute top-16 right-5 left-5 sm:left-auto sm:w-80 bg-[#0a0a0c]/90 backdrop-blur-2xl border border-white/10 rounded-2xl p-2.5 flex flex-col shadow-2xl z-30">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartScanner();
              }}
              className="text-left text-sm font-medium text-gray-200 hover:bg-white/10 px-3.5 py-2.5 rounded-xl cursor-pointer"
            >
              Demo Scanner
            </button>
            <div className="h-px bg-white/10 my-1.5 mx-2" />
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="text-left text-sm font-medium text-rose-300 hover:bg-white/10 px-3.5 py-2.5 rounded-xl cursor-pointer"
              >
                Sign Out ({user.name})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('login');
                  }}
                  className="text-left text-sm font-medium text-gray-200 hover:bg-white/10 px-3.5 py-2.5 rounded-xl cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('register');
                  }}
                  className="mt-1 flex items-center justify-center gap-2 bg-[#fdfdfd] text-[#050505] py-2.5 px-4 rounded-xl text-sm font-semibold cursor-pointer"
                >
                  <span>Start for Free</span>
                  <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                </button>
              </>
            )}
          </div>
        )}
      </header>

      {/* Center Hero Copy */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-5 text-center">
        <div className="max-w-4xl mx-auto">
          <h1 className="font-medium tracking-[-0.025em] text-white text-[clamp(2.8rem,7.2vw,5.6rem)] leading-[1.01]">
            <span className="block overflow-hidden">
              <span className="block hero-line-anim" style={{ animationDelay: '0.08s' }}>
                Where should you
              </span>
            </span>
            <span className="block overflow-hidden">
              <span className="block hero-line-anim" style={{ animationDelay: '0.18s' }}>
                open <span className="font-serif-italic text-violet-200 font-normal">next?</span>
              </span>
            </span>
          </h1>

          <p
            className="hero-fade-anim mt-5 text-[15.5px] sm:text-[18px] leading-relaxed font-light text-gray-100/90 max-w-2xl mx-auto"
            style={{ animationDelay: '0.35s' }}
          >
            Split any city into zones, weigh local footfall and demand anchors against competitors,
            and pinpoint prime business locations with AI location intelligence.
          </p>

          <div
            className="hero-fade-anim mt-7 flex flex-wrap items-center justify-center gap-3"
            style={{ animationDelay: '0.52s' }}
          >
            <button
              type="button"
              onClick={onStartScanner}
              className="h-11 px-6 rounded-full bg-[#fdfdfd] hover:bg-white text-[#050505] text-sm font-semibold inline-flex items-center gap-2 shadow-[0_8px_30px_rgba(255,255,255,0.16)] transition cursor-pointer"
            >
              <span>Explore Demo Scanner</span>
              <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
            </button>
            <button
              type="button"
              onClick={onExploreJaipurDemo}
              className="h-11 px-6 rounded-full bg-black/75 hover:bg-black/60 text-gray-200 border border-white/15 hover:border-white/25 backdrop-blur-md text-sm font-medium inline-flex items-center gap-2 transition cursor-pointer"
            >
              <span>Explore Jaipur Demo</span>
              <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
            </button>
          </div>
        </div>
      </div>

      {/* Subtle Bottom Strip */}
      <footer className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400/80">
        <span>Decision support, not a guarantee · Public Maps &amp; OpenStreetMap data</span>
        <span>9-Zone Heatmaps · Review Gap Extraction · Break-Even Simulator</span>
      </footer>
    </main>
  );
}
