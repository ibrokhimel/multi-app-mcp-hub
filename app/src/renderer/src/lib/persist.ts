/**
 * Per-viewer conveniences kept in localStorage (page, draft, filters, Try-it values).
 * Storage can be missing or throw (private mode, cleared data), so every access is guarded
 * and the app works the same without it.
 */
const PREFIX = 'mcphub:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // storage unavailable: the value just isn't remembered
  }
}
