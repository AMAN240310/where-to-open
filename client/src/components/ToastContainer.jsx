const TOAST_STYLES = {
  success: {
    border: 'border-emerald-500/35',
    bg: 'bg-[#081512]/90',
    iconBg: 'bg-emerald-500/15 text-[#00f090]',
    icon: 'check_circle',
    bar: 'bg-[#00f090]',
  },
  error: {
    border: 'border-rose-500/40',
    bg: 'bg-[#190b0f]/92',
    iconBg: 'bg-rose-500/15 text-rose-400',
    icon: 'error',
    bar: 'bg-rose-500',
  },
  warning: {
    border: 'border-amber-500/40',
    bg: 'bg-[#171208]/92',
    iconBg: 'bg-amber-500/15 text-amber-300',
    icon: 'warning',
    bar: 'bg-amber-400',
  },
  info: {
    border: 'border-violet-500/35',
    bg: 'bg-[#0d0c18]/92',
    iconBg: 'bg-violet-500/15 text-violet-300',
    icon: 'info',
    bar: 'bg-violet-400',
  },
};

export default function ToastContainer({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-20 right-4 z-[900] flex flex-col gap-2.5 w-[min(370px,calc(100vw-2rem))] pointer-events-none"
    >
      {toasts.map((t) => {
        const style = TOAST_STYLES[t.type] || TOAST_STYLES.info;
        return (
          <div
            key={t.id}
            role="status"
            className={`toast-enter pointer-events-auto relative overflow-hidden rounded-2xl border ${style.border} ${style.bg} backdrop-blur-xl shadow-[0_18px_45px_rgba(0,0,0,0.65)] px-3.5 py-3 flex items-start gap-3`}
          >
            <div
              className={`w-8 h-8 rounded-xl ${style.iconBg} flex items-center justify-center shrink-0 mt-0.5`}
            >
              <span className="material-symbols-outlined text-[18px]">{style.icon}</span>
            </div>
            <div className="flex-1 min-w-0">
              {t.title && (
                <div className="text-xs font-bold text-white tracking-tight truncate">
                  {t.title}
                </div>
              )}
              <div className="text-xs text-gray-300 leading-snug mt-0.5 break-words">
                {t.message}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-gray-400 hover:text-white p-0.5 rounded-lg hover:bg-white/10 transition cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
            <div className={`absolute bottom-0 left-0 right-0 h-[2px] ${style.bar} opacity-60`} />
          </div>
        );
      })}
    </div>
  );
}
