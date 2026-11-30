import { useState } from 'react';

const GLOBE_POSTER =
  'https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/82e7eb75-c65f-490a-99b5-f3d1cad54200.webp';
const GLOBE_VIDEO =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260912_104036_bd6924f6-3c8e-417e-8465-6d03c8c2e9e6.mp4';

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
      if (!res.ok) {
        throw new Error(data.error || 'Demo login failed');
      }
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
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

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
    <div className="relative min-h-screen w-full bg-black text-white overflow-x-hidden flex flex-col justify-between">
      {/* Ambient Video Background */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <video
          autoPlay
          loop
          muted
          playsInline
          poster={GLOBE_POSTER}
          className="w-full h-full object-cover opacity-45 saturate-110 brightness-90"
        >
          <source src={GLOBE_VIDEO} type="video/mp4" />
        </video>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(13,10,24,0.28) 0%, rgba(0,0,0,0.86) 75%, #000 100%)',
          }}
        />
      </div>

      <div className="relative z-10 min-h-screen flex flex-col justify-between px-5 sm:px-10 py-6 max-w-6xl w-full mx-auto">
        {/* Header */}
        <header className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackHome}
            className="text-xl font-extrabold tracking-tight text-white cursor-pointer flex items-baseline"
          >
            Where to Open
            <span className="text-sm font-medium text-[#9d72ff] ml-0.5">.ai</span>
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExploreDemo}
              className="hidden sm:inline-block text-xs font-medium text-gray-300 hover:text-white px-3 py-1.5 rounded-full hover:bg-white/10 transition cursor-pointer"
            >
              Explore Heatmaps
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-200 border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] backdrop-blur-md px-3.5 py-1.5 rounded-full transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">arrow_back</span>
              <span>Back to Home</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 flex items-center justify-center py-8">
          <div
            className={`w-full ${
              isRegister ? 'grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch' : 'max-w-[440px]'
            }`}
          >
            {/* Auth Card */}
            <div
              className={`${
                isRegister ? 'lg:col-span-7' : 'w-full'
              } relative overflow-hidden rounded-[22px] bg-[#0c0d10]/78 backdrop-blur-2xl border border-white/[0.12] p-7 sm:p-9 shadow-[0_24px_70px_rgba(0,0,0,0.7),0_0_50px_rgba(135,90,255,0.12)]`}
            >
              <div className="absolute top-0 left-[15%] right-[15%] h-px bg-gradient-to-r from-transparent via-[#af82ff]/75 to-transparent" />

              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-[11.5px] font-semibold text-violet-200 mb-4">
                <span className="w-1.5 h-1.5 rounded-full bg-[#9d72ff] shadow-[0_0_8px_#9d72ff]" />
                {isRegister ? 'Unlimited Scan Access Included' : 'Operational Intelligence'}
              </div>

              <h1 className="text-[27px] font-bold tracking-tight leading-tight text-white mb-2">
                {isRegister ? (
                  <>
                    Deploy location <span className="font-serif-italic text-[#cfb9ff] font-normal">intelligence</span>
                  </>
                ) : (
                  <>
                    Sign in to <span className="font-serif-italic text-[#cfb9ff] font-normal">Where to Open</span>
                  </>
                )}
              </h1>
              <p className="text-[13.5px] text-gray-400 leading-relaxed mb-6">
                {isRegister
                  ? 'Start scouting prime locations, benchmark competitor footfall, and spot review rating gaps in seconds.'
                  : 'Access your 9-zone location heatmap pipelines, competitor gap analytics, and saved footprint models.'}
              </p>

              {/* Demo Account Quick Access */}
              <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-[11px] text-emerald-100 leading-snug">
                  <div className="font-semibold text-[#00f090]">Demo Analyst Account</div>
                  <div className="font-mono text-gray-300 mt-0.5">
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
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-100 text-[11px] font-medium cursor-pointer transition"
                    >
                      Fill
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleDemoLogin}
                    className="px-3 py-1.5 rounded-lg bg-[#00f090] hover:brightness-110 text-[#00210f] text-[11px] font-bold cursor-pointer transition"
                  >
                    Demo Login →
                  </button>
                </div>
              </div>

              {/* Social SSO Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
                <button
                  type="button"
                  onClick={() => handleSsoClick('Google')}
                  className="h-10 rounded-xl border border-white/[0.13] bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/25 text-gray-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24">
                    <path
                      fill="#EA4335"
                      d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.4 9 5 12 5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3 0-.8.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15.2c0 2.8.7 5.5 1.9 7.9l3.7-2.9c-.8-.7-1.4-1.6-1.7-2.6z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23.5c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.4-6.4-5.2L1.9 16.5C3.7 20.2 7.5 23.5 12 23.5z"
                    />
                  </svg>
                  {isRegister ? 'Sign up with Google' : 'Google'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSsoClick('GitHub')}
                  className="h-10 rounded-xl border border-white/[0.13] bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/25 text-gray-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                  GitHub
                </button>
              </div>

              <div className="flex items-center my-4 text-[11px] uppercase tracking-wider text-white/35">
                <span className="flex-1 h-px bg-white/10" />
                <span className="px-3">
                  {isRegister ? 'or register with work credentials' : 'or sign in with work email'}
                </span>
                <span className="flex-1 h-px bg-white/10" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {isRegister ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-300 mb-1.5" htmlFor="reg-name">
                        Full Name
                      </label>
                      <div className="relative">
                        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-[17px]">
                          person
                        </span>
                        <input
                          id="reg-name"
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Jane Doe"
                          className="w-full h-11 rounded-xl bg-[#121318]/90 border border-white/[0.14] focus:border-[#9d72ff] focus:ring-2 focus:ring-[#9d72ff]/25 pl-10 pr-3 text-sm text-white placeholder-gray-500 outline-none transition"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-300 mb-1.5" htmlFor="reg-email">
                        Work Email
                      </label>
                      <div className="relative">
                        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-[17px]">
                          mail
                        </span>
                        <input
                          id="reg-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="jane@brand.com"
                          className="w-full h-11 rounded-xl bg-[#121318]/90 border border-white/[0.14] focus:border-[#9d72ff] focus:ring-2 focus:ring-[#9d72ff]/25 pl-10 pr-3 text-sm text-white placeholder-gray-500 outline-none transition"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-gray-300 mb-1.5" htmlFor="login-email">
                      Work Email
                    </label>
                    <div className="relative">
                      <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-[17px]">
                        mail
                      </span>
                      <input
                        id="login-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="alex@franchisegroup.com"
                        className="w-full h-11 rounded-xl bg-[#121318]/90 border border-white/[0.14] focus:border-[#9d72ff] focus:ring-2 focus:ring-[#9d72ff]/25 pl-10 pr-3 text-sm text-white placeholder-gray-500 outline-none transition"
                      />
                    </div>
                  </div>
                )}

                {isRegister && (
                  <div>
                    <label className="block text-xs font-medium text-gray-300 mb-1.5">
                      Target Business Vertical
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {VERTICALS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setVertical(v)}
                          className={`px-3 py-1 rounded-full text-xs border transition cursor-pointer ${
                            vertical === v
                              ? 'bg-[#9d72ff]/25 border-[#9d72ff] text-white font-semibold'
                              : 'bg-white/[0.05] border-white/[0.12] text-gray-300 hover:bg-white/[0.1]'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-gray-300 mb-1.5">
                    <label htmlFor="auth-pass">
                      {isRegister ? 'Create Password' : 'Password'}
                    </label>
                    {!isRegister && (
                      <button
                        type="button"
                        onClick={() =>
                          onToast?.({
                            type: 'info',
                            title: 'Password Reset',
                            message: 'Local accounts can register a new email or reset via server/data/auth/users.json.',
                          })
                        }
                        className="text-[#a47eff] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-[17px]">
                      lock
                    </span>
                    <input
                      id="auth-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full h-11 rounded-xl bg-[#121318]/90 border border-white/[0.14] focus:border-[#9d72ff] focus:ring-2 focus:ring-[#9d72ff]/25 pl-10 pr-10 text-sm text-white placeholder-gray-500 outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label="Toggle password visibility"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">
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
                            strength >= step
                              ? 'bg-[#00f090] shadow-[0_0_6px_rgba(0,240,144,0.45)]'
                              : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {isRegister ? (
                  <label className="flex items-start gap-2.5 text-xs text-gray-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 accent-[#9d72ff]"
                    />
                    <span>
                      I agree to the <span className="text-violet-300">Terms of Service</span> and{' '}
                      <span className="text-violet-300">Privacy Policy</span>.
                    </span>
                  </label>
                ) : (
                  <div className="flex items-center justify-between text-xs text-gray-400">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => setRememberDevice(e.target.checked)}
                        className="accent-[#9d72ff]"
                      />
                      <span>Remember device for 30 days</span>
                    </label>
                    <span className="text-[11px] text-gray-500">HMAC Session</span>
                  </div>
                )}

                {error && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-11 rounded-full bg-white hover:bg-gray-100 disabled:opacity-60 text-[#050505] text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-[0_4px_20px_rgba(255,255,255,0.18)] transition cursor-pointer"
                >
                  <span>
                    {isSubmitting
                      ? 'Please wait…'
                      : isRegister
                        ? 'Create Free Account (Unlimited Scans)'
                        : 'Sign In to Platform'}
                  </span>
                  <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                </button>
              </form>

              {!isRegister && (
                <div className="mt-5 px-3 py-2 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-between text-[11px] text-violet-200">
                  <span className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00f090] shadow-[0_0_6px_#00f090]" />
                    Scout Engines: 40+ Indian Cities Live
                  </span>
                  <span>Unlimited Scans</span>
                </div>
              )}

              <div className="mt-5 text-center text-xs text-gray-400">
                {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    onSwitchMode(isRegister ? 'login' : 'register');
                  }}
                  className="text-white font-semibold hover:text-[#9d72ff] transition cursor-pointer ml-1"
                >
                  {isRegister ? 'Sign in' : 'Create free account'}
                </button>
              </div>
            </div>

            {/* Right Benefit Deck on Register */}
            {isRegister && (
              <aside className="lg:col-span-5 rounded-[22px] bg-[#101117]/70 backdrop-blur-2xl border border-white/[0.09] p-7 flex flex-col justify-between gap-6">
                <div>
                  <div className="text-[11px] uppercase tracking-widest text-[#9d72ff] font-bold mb-1.5">
                    Included In Free Analyst Tier
                  </div>
                  <h2 className="text-xl font-bold tracking-tight text-white mb-6">
                    Everything you need to pick winning spots
                  </h2>

                  <div className="space-y-4">
                    {[
                      [
                        'grid_view',
                        '9-Zone Footfall Heatmaps',
                        'Algorithmic clustering across Tier-1 and Tier-2 Indian metros with sub-locality drilldowns.',
                      ],
                      [
                        'chat',
                        'Competitor <4.0★ Sentiment Gap',
                        'Pinpoint underserved customer demands, wait times, and menu complaints nearby.',
                      ],
                      [
                        'tune',
                        'Demand Anchor Weighting',
                        'Fine-tune coefficients for proximity to universities, tech corridors, and metro stations.',
                      ],
                      [
                        'payments',
                        'Breakeven & Rent Estimator',
                        'Estimate required daily ticket counts and payback timelines before signing commercial leases.',
                      ],
                    ].map(([icon, title, desc]) => (
                      <div key={title} className="flex items-start gap-3.5">
                        <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-200 flex items-center justify-center shrink-0">
                          <span className="material-symbols-outlined text-[17px]">{icon}</span>
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-gray-100">{title}</h4>
                          <p className="text-xs text-gray-400 leading-relaxed mt-0.5">{desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-black/55 border border-white/[0.08]">
                    <div className="flex justify-between items-center text-[11px] text-gray-400 mb-2">
                      <span>TELEMETRY FEED · ASHOK NAGAR, JAI</span>
                      <span className="font-bold text-[#00f090]">87.0 / 100 · PRIME</span>
                    </div>
                    <div className="flex gap-1 h-5 items-end">
                      {[35, 48, 62, 80, 100, 90, 70, 45, 30].map((h, i) => (
                        <div
                          key={i}
                          style={{ height: `${h}%` }}
                          className={`flex-1 rounded-xs ${
                            i === 4 || i === 5
                              ? 'bg-[#00f090] shadow-[0_0_6px_rgba(0,240,144,0.5)]'
                              : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-white/[0.08] pt-3.5 text-[11px] text-gray-500">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px] text-[#00f090]">
                        verified_user
                      </span>
                      Scrypt Auth
                    </span>
                    <span>9-Zone Engine</span>
                    <span>Instant PDF Export</span>
                  </div>
                </div>
              </aside>
            )}
          </div>
        </main>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 pt-4">
          <span>© 2026 Where to Open.ai — Location Intelligence</span>
          <div className="flex items-center gap-4">
            <span>Decision support, not a guarantee</span>
            <span>Public Maps &amp; OSM data</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
