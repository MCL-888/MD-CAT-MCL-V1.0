import type {AppSettings} from '../types/catalog';

const SETTINGS_KEY = 'md_catalogos_settings_v1';

function sanitizeBaseUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (/^(https?:\/\/|\.\/|\/)/i.test(s)) return s;
  return './catalog-data/';
}

function sanitizeSuiteUrl(raw?: string): string {
  const s = String(raw || '').trim();
  return /^(https?:\/\/|\.\/|\/)/i.test(s) ? s : '';
}

const ENV_BASE_URL = sanitizeBaseUrl(
  (import.meta as unknown as {env?: Record<string, string | undefined>}).env?.VITE_CATALOG_BASE_URL,
);
const ENV_SUITE_URL = sanitizeSuiteUrl(
  (import.meta as unknown as {env?: Record<string, string | undefined>}).env?.VITE_MD_SUITE_URL,
);

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  catalogBaseUrl: ENV_BASE_URL,
  mdSuiteUrl: ENV_SUITE_URL,
  lruMaxMb: 60,
  pinEnabled: false,
  pinHash: '',
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {...DEFAULT_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      catalogBaseUrl:
        typeof parsed.catalogBaseUrl === 'string' && parsed.catalogBaseUrl.trim()
          ? parsed.catalogBaseUrl.trim()
          : DEFAULT_SETTINGS.catalogBaseUrl,
      mdSuiteUrl: typeof parsed.mdSuiteUrl === 'string' ? parsed.mdSuiteUrl.trim() : DEFAULT_SETTINGS.mdSuiteUrl,
      lruMaxMb:
        typeof parsed.lruMaxMb === 'number' && parsed.lruMaxMb >= 10 && parsed.lruMaxMb <= 500
          ? parsed.lruMaxMb
          : DEFAULT_SETTINGS.lruMaxMb,
      pinEnabled: Boolean(parsed.pinEnabled && parsed.pinHash),
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : '',
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors on small settings object
  }
}

export function applyTheme(theme: 'light' | 'dark'): void {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.getElementById('metaThemeColor');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#061812' : '#0A2E20');
}

export async function hashPin(pin: string): Promise<string> {
  const clean = String(pin || '').trim();
  const data = new TextEncoder().encode(`md_catalogos::${clean}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple deterministic fallback for insecure http contexts
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}
