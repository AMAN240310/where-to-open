import { useState } from 'react';
import { FacetGlassMark } from './Navbar.jsx';

const VERTICALS = ['Cafe & Dining', 'Healthcare', 'Retail', 'Fitness', 'Pharmacy'];

function calcStrength(password) {
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d|[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
}

export default function AuthPages({
  mode = 'login',
  theme = 'dark',
  onToggleTheme,
  onSwitchMode,
  onBackHome,
  onExploreDemo,
  onAuthSuccess,
  onToast,
}) {
  const isRegister = mode === 'register';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [vertical, setVertical] = useState('Cafe & Dining');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const strength = calcStrength(password);

  function handleSsoClick(provider) {
    onToast?.({
      type: 'info',
      title: `${provider} SSO`,
      message: `${provider} OAuth is not configured locally — use Demo Login or email credentials below.`,
    });
  }

  async function handleDemoLogin() {
    setError('');
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rememberDevice: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Demo login failed');
      onToast?.({
        type: 'success',
        title: 'Demo Account Signed In',
        message: `Signed in as ${data.user.name} (${data.user.email}) with unlimited scans.`,
      });
      onAuthSuccess?.(data.user, data.token);
    } catch (err) {
      setError(err.message);
      onToast?.({ type: 'error', title: 'Demo Login Failed', message: err.message });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (isRegister && !acceptedTerms) {
      setError('Please accept the Terms of Service to create an account.');
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const body = isRegister
        ? {
            name: name.trim(),
            email: email.trim(),
            password,
            targetVertical: vertical,
            rememberDevice,
          }
        : {
            email: email.trim(),
            password,
            rememberDevice,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');

      onToast?.({
        type: 'success',
        title: isRegister ? 'Account Created' : 'Welcome Back',
        message: `Signed in as ${data.user.name} with unlimited scan access.`,
      });
      onAuthSuccess?.(data.user, data.token);
    } catch (err) {
      setError(err.message);
      onToast?.({
        type: 'error',
        title: isRegister ? 'Registration Failed' : 'Sign In Failed',
        message: err.message,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full bg-facet-ambient text-white overflow-x-hidden flex flex-col justify-between px-[5.5vw] py-[5vh]">
      <header className="glass-slab h-14 px-6 flex items-center justify-between max-w-6xl w-full mx-auto">
        <button
          type="button"
          onClick={onBackHome}
          className="flex items-center gap-2.5 text-sm font-medium text-white cursor-pointer"
        >
          <FacetGlassMark size={18} />
          <span>Where to Open</span>
        </button>

        <div className="flex items-center gap-3 text-xs">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-pressed={theme === 'light'}
              title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              className="inline-flex items-center gap-1.5 text-white/80 hover:text-white border border-white/[0.12] bg-white/[0.04] px-2.5 py-1.5 rounded-md transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">
                {theme === 'light' ? 'dark_mode' : 'light_mode'}
              </span>
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExploreDemo}
            className="hidden sm:inline-block text-white/60 hover:text-[#36d67e] transition cursor-pointer"
          >
            Jaipur Demo
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-white/80 hover:text-white border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 rounded-md transition cursor-pointer"
          >
            ← Back
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center py-8 max-w-6xl w-full mx-auto">
        <div
          className={`w-full ${
            isRegister ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch' : 'max-w-[440px]'
          }`}
        >
          <div className={`${isRegister ? 'lg:col-span-7' : 'w-full'} glass-slab p-7 sm:p-9`}>
            <p className="text-[10.5px] uppercase tracking-[0.2em] text-white/40 font-medium mb-3">
              {isRegister ? 'UNLIMITED ACCESS STUDIO' : 'WORKSPACE AUTHENTICATION'}
            </p>
            <h1 className="facet-headline text-3xl font-medium tracking-[-0.03em] leading-tight mb-2">
              {isRegister ? 'Create your account.' : 'Sign in to Studio.'}
            </h1>
            <p className="text-xs text-white/55 leading-relaxed mb-6">
              {isRegister
                ? 'Save city scans, bookmarked zones, and commercial property comparisons locally.'
                : 'Resume your saved location scans, property quotes, and break-even models.'}
            </p>

            {/* Quick Demo Account */}
            <div className="mb-5 glass-subslab p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="text-[11px] text-white/60 leading-snug">
                <div className="font-medium text-[#b9abff]">Demo Analyst Account</div>
                <div className="font-mono text-white/85 mt-0.5">
                  demo@wheretoopen.ai · DemoUser@2026
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {!isRegister && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('demo@wheretoopen.ai');
                      setPassword('DemoUser@2026');
                      setError('');
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-white/[0.07] hover:bg-white/[0.14] text-white text-[11px] font-medium cursor-pointer transition"
                  >
                    Fill
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleDemoLogin}
                  className="studio-pill px-3.5 py-1.5 text-[11px] cursor-pointer"
                >
                  Demo login →
                </button>
              </div>
            </div>

            {/* Social SSO */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
              <button
                type="button"
                onClick={() => handleSsoClick('Google')}
                className="h-10 rounded-lg border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.08] text-white/85 text-xs font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <svg width="15" height="15" viewBox="0 0 24 24">
                  <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.4 9 5 12 5z" />
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z" />
                  <path fill="#FBBC05" d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3 0-.8.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15.2c0 2.8.7 5.5 1.9 7.9l3.7-2.9c-.8-.7-1.4-1.6-1.7-2.6z" />
                  <path fill="#34A853" d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.4-6.4-5.2L1.9 16.5C3.7 20.2 7.5 23.5 12 23.5z" />
                </svg>
                {isRegister ? 'Google Sign Up' : 'Google'}
              </button>
              <button
                type="button"
                onClick={() => handleSsoClick('GitHub')}
                className="h-10 rounded-lg border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.08] text-white/85 text-xs font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
                GitHub
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {isRegister ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-white/60 mb-1.5" htmlFor="reg-name">
                      Full Name
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jane Doe"
                      className="w-full h-10 rounded-lg bg-[#09090c] border border-white/[0.12] focus:border-[#b9abff] px-3 text-sm text-white placeholder-white/25 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-white/60 mb-1.5" htmlFor="reg-email">
                      Work Email
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jane@brand.com"
                      className="w-full h-10 rounded-lg bg-[#09090c] border border-white/[0.12] focus:border-[#b9abff] px-3 text-sm text-white placeholder-white/25 outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs text-white/60 mb-1.5" htmlFor="login-email">
                    Work Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@franchisegroup.com"
                    className="w-full h-10 rounded-lg bg-[#09090c] border border-white/[0.12] focus:border-[#b9abff] px-3 text-sm text-white placeholder-white/25 outline-none"
                  />
                </div>
              )}

              {isRegister && (
                <div>
                  <label className="block text-xs text-white/60 mb-1.5">Business Vertical</label>
                  <div className="flex flex-wrap gap-1.5">
                    {VERTICALS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVertical(v)}
                        className={`px-3 py-1 rounded-md text-xs border transition cursor-pointer ${
                          vertical === v
                            ? 'bg-[#b9abff]/20 border-[#b9abff] text-white font-medium'
                            : 'bg-white/[0.04] border-white/[0.1] text-white/60 hover:text-white'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-white/60 mb-1.5" htmlFor="auth-pass">
                  {isRegister ? 'Create Password' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="auth-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full h-10 rounded-lg bg-[#09090c] border border-white/[0.12] focus:border-[#b9abff] pl-3 pr-10 text-sm text-white placeholder-white/25 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[17px]">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
                {isRegister && (
                  <div className="grid grid-cols-4 gap-1.5 mt-2">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 rounded-full transition ${
                          strength >= step ? 'bg-[#36d67e]' : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              {isRegister ? (
                <label className="flex items-center gap-2 text-xs text-white/55 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="accent-[#36d67e]"
                  />
                  <span>I agree to the Terms of Service &amp; Privacy Policy.</span>
                </label>
              ) : (
                <div className="flex items-center justify-between text-xs text-white/55">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberDevice}
                      onChange={(e) => setRememberDevice(e.target.checked)}
                      className="accent-[#36d67e]"
                    />
                    <span>Remember device</span>
                  </label>
                  <span className="text-[11px] text-white/35">HMAC Session</span>
                </div>
              )}

              {error && (
                <div className="rounded-lg bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="studio-pill w-full h-10 text-xs sm:text-sm cursor-pointer"
              >
                {isSubmitting
                  ? 'Please wait…'
                  : isRegister
                    ? 'Create Free Account (Unlimited)'
                    : 'Sign in'}
              </button>
            </form>

            <div className="mt-5 text-center text-xs text-white/50">
              {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  onSwitchMode(isRegister ? 'login' : 'register');
                }}
                className="text-white font-medium hover:text-[#b9abff] hover:underline transition cursor-pointer ml-1"
              >
                {isRegister ? 'Sign in' : 'Create free account'}
              </button>
            </div>
          </div>

          {isRegister && (
            <aside className="lg:col-span-5 glass-slab p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.2em] text-white/40 font-medium mb-2">
                  INCLUDED MODULES
                </div>
                <h2 className="text-xl font-medium text-white mb-6">
                  Location studio built in smoked glass.
                </h2>
                <div className="space-y-4 text-xs text-white/60 leading-relaxed">
                  <p>
                    <strong className="text-white">Multi-Zone Sharding</strong> — Cluster rivals &amp;
                    footfall anchors across 4×4, 3×3, or 2×2 city grids with sub-zone drilldowns.
                  </p>
                  <p>
                    <strong className="text-white">Property Comps</strong> — On-demand Lease &amp;
                    Buy listings separating carpet and super built-up pricing.
                  </p>
                  <p>
                    <strong className="text-white">Review Evidence</strong> — Grounded complaints
                    from sub-4.0★ rivals with review citations.
                  </p>
                  <p>
                    <strong className="text-white">Saved Workspace History</strong> — Automatic scan
                    archive and bookmarked zones persisted in your sidebar.
                  </p>
                </div>
              </div>
              <div className="glass-subslab p-3 text-[11px] text-white/50 flex justify-between">
                <span>Scrypt Auth + Unlimited Scans</span>
                <span className="text-[#36d67e]">Active</span>
              </div>
            </aside>
          )}
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto flex justify-between text-[11px] text-white/35">
        <span>© Where to Open Lab</span>
        <span>KHR_materials_dispersion Inspired UI</span>
      </footer>
    </div>
  );
}
