import type {AdvisorContact, AppSettings} from '../types/catalog';

const SETTINGS_KEY = 'md_catalogos_settings_v1';
const RECENT_SEARCHES_KEY = 'md_catalogos_recent_searches_v1';
const FAVORITE_CATALOGS_KEY = 'md_catalogos_fav_catalogs_v1';

const PBKDF2_PREFIX = 'pbkdf2$';
const PBKDF2_ITERATIONS = 100_000;

export function isSafeHttpOrRelativeUrl(raw?: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  // Block protocol-relative URLs (//evil.com), whitespace/control chars, and dangerous schemes
  if (s.startsWith('//') || /[\u0000-\u001f\u007f]/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return /^(\.\/|\/(?!\/))/.test(s);
}

export function sanitizeBaseUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (isSafeHttpOrRelativeUrl(s)) return s;
  return './catalog-data/';
}

export function sanitizeSuiteUrl(raw?: string): string {
  const s = String(raw || '').trim();
  return isSafeHttpOrRelativeUrl(s) ? s : '';
}

function sanitizeTextField(raw: unknown, maxLen: number): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen) : '';
}

export const DEFAULT_ADVISOR: AdvisorContact = {
  enabled: false,
  name: '',
  role: '',
  phone: '',
  email: '',
  branch: '',
};

export function sanitizeAdvisorContact(raw: unknown): AdvisorContact {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_ADVISOR};
  const obj = raw as Partial<AdvisorContact>;
  return {
    enabled: Boolean(obj.enabled),
    name: sanitizeTextField(obj.name, 80),
    role: sanitizeTextField(obj.role, 80),
    phone: sanitizeTextField(obj.phone, 40),
    email: sanitizeTextField(obj.email, 90),
    branch: sanitizeTextField(obj.branch, 80),
  };
}

export function hasAdvisorContactInfo(advisor?: AdvisorContact | null): boolean {
  if (!advisor || !advisor.enabled) return false;
  return Boolean(advisor.name || advisor.phone || advisor.email || advisor.branch);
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
  lruMaxMb: 120,
  pinEnabled: false,
  pinHash: '',
  advisor: {...DEFAULT_ADVISOR},
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {...DEFAULT_SETTINGS, advisor: {...DEFAULT_ADVISOR}};
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      catalogBaseUrl:
        typeof parsed.catalogBaseUrl === 'string' && parsed.catalogBaseUrl.trim()
          ? sanitizeBaseUrl(parsed.catalogBaseUrl)
          : DEFAULT_SETTINGS.catalogBaseUrl,
      mdSuiteUrl:
        typeof parsed.mdSuiteUrl === 'string'
          ? sanitizeSuiteUrl(parsed.mdSuiteUrl)
          : DEFAULT_SETTINGS.mdSuiteUrl,
      lruMaxMb:
        typeof parsed.lruMaxMb === 'number' && parsed.lruMaxMb >= 10 && parsed.lruMaxMb <= 1000
          ? parsed.lruMaxMb
          : DEFAULT_SETTINGS.lruMaxMb,
      pinEnabled: Boolean(parsed.pinEnabled && parsed.pinHash),
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : '',
      advisor: sanitizeAdvisorContact(parsed.advisor),
    };
  } catch {
    return {...DEFAULT_SETTINGS, advisor: {...DEFAULT_ADVISOR}};
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    const sanitized: AppSettings = {
      ...settings,
      catalogBaseUrl: sanitizeBaseUrl(settings.catalogBaseUrl),
      mdSuiteUrl: sanitizeSuiteUrl(settings.mdSuiteUrl),
      lruMaxMb: Math.max(10, Math.min(1000, Number(settings.lruMaxMb) || DEFAULT_SETTINGS.lruMaxMb)),
      advisor: sanitizeAdvisorContact(settings.advisor),
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore quota errors on small settings object
  }
}

export function applyTheme(theme: 'light' | 'dark', accent: 'green' | 'blue' = 'green'): void {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', accent);
  const meta = document.getElementById('metaThemeColor');
  if (meta) {
    if (accent === 'blue') {
      meta.setAttribute('content', theme === 'dark' ? '#060E1C' : '#091E3A');
    } else {
      meta.setAttribute('content', theme === 'dark' ? '#061812' : '#0A2E20');
    }
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

async function legacyHashPin(pin: string): Promise<string> {
  const clean = String(pin || '').trim();
  const data = new TextEncoder().encode(`md_catalogos::${clean}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(buf));
  }
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

export async function hashPin(pin: string): Promise<string> {
  const clean = String(pin || '').trim();
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.getRandomValues === 'function') {
    const salt = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(salt);
    const derived = await derivePbkdf2Hex(clean, salt);
    return `${PBKDF2_PREFIX}${bytesToHex(salt)}$${derived}`;
  }
  return legacyHashPin(clean);
}

export function isLegacyPinHash(storedHash: string): boolean {
  return Boolean(storedHash) && !storedHash.startsWith(PBKDF2_PREFIX);
}

export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const clean = String(pin || '').trim();
  if (!clean || !storedHash) return false;

  if (storedHash.startsWith(PBKDF2_PREFIX)) {
    const rest = storedHash.slice(PBKDF2_PREFIX.length);
    const parts = rest.split('$');
    if (parts.length !== 2) return false;
    const rawSalt = hexToBytes(parts[0]);
    const expectedHex = parts[1];
    if (!rawSalt || !expectedHex || typeof crypto === 'undefined' || !crypto.subtle) return false;
    const salt = new Uint8Array(new ArrayBuffer(rawSalt.length));
    salt.set(rawSalt);
    const derived = await derivePbkdf2Hex(clean, salt);
    return constantTimeEqual(derived, expectedHex);
  }

  // Backward compatibility for legacy SHA-256 or FNV hashes
  const legacy = await legacyHashPin(clean);
  return constantTimeEqual(legacy, storedHash);
}

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length >= 2)
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function saveRecentSearch(query: string): string[] {
  const clean = String(query || '').trim();
  if (clean.length < 2) return loadRecentSearches();
  const prev = loadRecentSearches();
  const next = [clean, ...prev.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // ignore
  }
}

export function loadFavoriteCatalogIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITE_CATALOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveFavoriteCatalogIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITE_CATALOGS_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore
  }
}
