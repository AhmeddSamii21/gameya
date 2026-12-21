// Stage 24: local-only PIN lock. The PIN is stored only as a SHA-256 hash
// in localStorage, keyed per user id. This protects this device only — it
// is not server-side security. Unlocking is remembered once per browser
// session (sessionStorage); the member slip route is never locked.

const PIN_MAX_AGE = 60000;

export function pinStorageKey(uid) {
  return `gameya-pin-${uid}`;
}
function pinLockKey(uid) {
  return `gameya-pin-lock-${uid}`;
}
function pinSessionKey(uid) {
  return `gameya-pin-unlocked-${uid}`;
}

export function isValidPin(pin) {
  return typeof pin === "string" && /^\d{4}$/.test(pin);
}

export async function hashPin(pin) {
  const text = String(pin);
  try {
    if (crypto?.subtle?.digest) {
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // fall through to the local fallback below
  }
  // Non-secure-context fallback (local device only): still never store the
  // raw PIN.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return `fallback-${h1.toString(16)}-${h2.toString(16)}`;
}

export function getPinHash(uid) {
  if (!uid) return "";
  try {
    return localStorage.getItem(pinStorageKey(uid)) || "";
  } catch {
    return "";
  }
}

export function hasPin(uid) {
  return Boolean(getPinHash(uid));
}

export async function setPin(uid, pin) {
  if (!uid || !isValidPin(pin)) return false;
  try {
    localStorage.setItem(pinStorageKey(uid), await hashPin(pin));
    clearPinLockState(uid);
    return true;
  } catch {
    return false;
  }
}

export function clearPin(uid) {
  if (!uid) return;
  try {
    localStorage.removeItem(pinStorageKey(uid));
    localStorage.removeItem(pinLockKey(uid));
    sessionStorage.removeItem(pinSessionKey(uid));
  } catch {
    // storage unavailable; nothing persisted to clear
  }
}

export function isPinUnlockedForSession(uid) {
  if (!uid) return true;
  if (!hasPin(uid)) return true;
  try {
    return sessionStorage.getItem(pinSessionKey(uid)) === "1";
  } catch {
    return false;
  }
}

export function markPinUnlocked(uid) {
  try {
    sessionStorage.setItem(pinSessionKey(uid), "1");
  } catch {
    // session storage unavailable; lock will ask again next navigation
  }
}

export function getPinLockState(uid) {
  try {
    const raw = localStorage.getItem(pinLockKey(uid));
    if (!raw) return { fails: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      fails: Number.isInteger(parsed?.fails) ? parsed.fails : 0,
      lockedUntil: Number.isFinite(Number(parsed?.lockedUntil)) ? Number(parsed.lockedUntil) : 0,
    };
  } catch {
    return { fails: 0, lockedUntil: 0 };
  }
}

export function pinLockRemainingSeconds(uid, nowMs = Date.now()) {
  const { lockedUntil } = getPinLockState(uid);
  if (!lockedUntil || lockedUntil <= nowMs) return 0;
  return Math.ceil((lockedUntil - nowMs) / 1000);
}

// Returns true when the attempt matches. After 5 wrong attempts the lock
// engages for 60 seconds (stored locally, per uid).
export async function verifyPin(uid, pin) {
  if (!uid || !isValidPin(pin)) return false;
  if (pinLockRemainingSeconds(uid) > 0) return false;
  const stored = getPinHash(uid);
  if (!stored) return false;
  const candidate = await hashPin(pin);
  if (candidate === stored) {
    clearPinLockState(uid);
    markPinUnlocked(uid);
    return true;
  }
  const state = getPinLockState(uid);
  const fails = state.fails + 1;
  const lockedUntil = fails >= 5 ? Date.now() + PIN_MAX_AGE : 0;
  try {
    localStorage.setItem(pinLockKey(uid), JSON.stringify({ fails: lockedUntil ? 0 : fails, lockedUntil }));
  } catch {
    // ignore storage failures
  }
  return false;
}

function clearPinLockState(uid) {
  try {
    localStorage.removeItem(pinLockKey(uid));
  } catch {
    // ignore
  }
}
