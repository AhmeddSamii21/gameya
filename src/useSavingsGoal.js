import { useState } from "react";

// Stage 28: personal savings goal, local-only per uid.
// Stored under `gameya-savings-{uid}` in localStorage; never sent to the
// ledger/Firestore. Zero/blank object means "not set yet".
const EMPTY = { name: "", target: 0, saved: 0, monthly: 0 };

function normalize(value) {
  if (!value || typeof value !== "object") return null;
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const clean = {
    name: typeof value.name === "string" ? value.name : "",
    target: num(value.target),
    saved: num(value.saved),
    monthly: num(value.monthly),
  };
  return clean.target > 0 || clean.saved > 0 || clean.monthly > 0 || clean.name ? clean : null;
}

function readSavings(uid) {
  if (!uid) return null;
  try {
    const raw = window.localStorage.getItem(`gameya-savings-${uid}`);
    return raw ? normalize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function expectedFinishDateFor(monthsRemaining) {
  const date = new Date();
  date.setMonth(date.getMonth() + monthsRemaining);
  return date;
}

export function useSavingsGoal(uid) {
  const [savings, setSavings] = useState(() => readSavings(uid));
  const [prevUid, setPrevUid] = useState(uid);

  // Reload when the signed-in user changes (render-time reset, no effect).
  if (prevUid !== uid) {
    setPrevUid(uid);
    setSavings(readSavings(uid));
  }

  function saveSavings(next) {
    const clean = normalize(next) || { ...EMPTY, ...(next || {}) };
    setSavings(clean);
    if (!uid) return;
    try {
      window.localStorage.setItem(`gameya-savings-${uid}`, JSON.stringify(clean));
    } catch {
      // Storage full/blocked: keep the in-memory value for this session.
    }
  }

  function clearSavings() {
    setSavings(null);
    if (!uid) return;
    try {
      window.localStorage.removeItem(`gameya-savings-${uid}`);
    } catch {
      // Ignore storage errors.
    }
  }

  const target = savings?.target || 0;
  const saved = savings?.saved || 0;
  const monthly = savings?.monthly || 0;
  const progress = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
  const remaining = Math.max(0, target - saved);
  const monthsRemaining =
    remaining <= 0 ? 0 : monthly > 0 ? Math.ceil(remaining / monthly) : Infinity;

  return { savings, saveSavings, clearSavings, progress, remaining, monthsRemaining };
}
