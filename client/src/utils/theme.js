export const THEME_STORAGE_KEY = 'wto_theme';

export function normalizeTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

export function loadStoredTheme(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    if (!storage) return 'dark';
    return normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function saveStoredTheme(
  theme,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  const normalized = normalizeTheme(theme);
  try {
    storage?.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function applyThemeToDocument(theme, doc = typeof document !== 'undefined' ? document : null) {
  const normalized = normalizeTheme(theme);
  if (!doc?.documentElement) return normalized;

  const root = doc.documentElement;
  root.dataset.theme = normalized;
  root.classList.toggle('light', normalized === 'light');
  root.classList.toggle('dark', normalized === 'dark');

  const metaTheme = doc.querySelector?.('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', normalized === 'light' ? '#f3f5f8' : '#050507');
  }

  return normalized;
}
