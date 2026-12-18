// All data access lives here. The ledger lives in Firestore at
// ledgers/family, which is the single source of truth — the UI updates
// only come from the snapshot listener, never from local state edits.
// The UI never touches Firebase directly; only this file (and
// firebase.js for the db/auth instances) may import firebase.

import {
  doc,
  onSnapshot,
  getDoc,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
} from "firebase/auth";
import { db, auth } from "./firebase";

const ledgerRef = doc(db, "ledgers", "family");

export const MANAGER_EMAIL = "ahmedsamiiv@gmail.com";

function seedState() {
  return {
    monthlyAmount: 2000,
    currentMonth: 4,
    currentMonthLabel: "ديسمبر",
    lastUpdated: Date.now(),
    members: [
      { id: "m1", name: "محمد علي" },
      { id: "m2", name: "منى حسن" },
      { id: "m3", name: "كريم سمير", statusNote: "متأخر يومين", statusTone: "unpaid" },
      { id: "m4", name: "هبة محمود" },
      { id: "m5", name: "عمر خالد", statusNote: "آخر ميعاد النهارده", statusTone: "amber" },
      { id: "m6", name: "داليا فؤاد" },
      { id: "m7", name: "مصطفى رضا" },
      { id: "m8", name: "نهى أشرف" },
      { id: "m9", name: "يوسف نبيل" },
      { id: "m10", name: "سارة إبراهيم", statusNote: "باقي 3 أيام", statusTone: "muted" },
    ],
    payments: {
      4: { m1: true, m2: true, m4: true, m6: true, m7: true, m8: true, m9: true },
    },
  };
}

// Listen to the ledger document. Calls onData(state) on every change and
// returns the unsubscribe function. If the document does not exist yet,
// onData receives the seed state with needsSetup: true (demo data) and
// nothing is written — visitors never create the document.
export function subscribeLedger(onData, onError) {
  return onSnapshot(
    ledgerRef,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...seedState(), needsSetup: true });
      } else {
        onData({ ...snap.data(), needsSetup: false });
      }
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

// Called only after the manager signs in. Creates the document with the
// seed state if it still does not exist.
export async function ensureSeeded() {
  const snap = await getDoc(ledgerRef);
  if (!snap.exists()) {
    await setDoc(ledgerRef, { ...seedState(), lastUpdated: Date.now() });
  }
}

// Read the current stored state (used before a write so the write is based
// on the latest document, not on possibly stale local state).
async function readLedger() {
  const snap = await getDoc(ledgerRef);
  if (snap.exists()) return { exists: true, state: snap.data() };
  return { exists: false, state: seedState() };
}

export async function markPaid(memberId) {
  const { exists, state } = await readLedger();
  const month = state.currentMonth;
  if (!state.payments) state.payments = {};
  if (!state.payments[month]) state.payments[month] = {};
  state.payments[month][memberId] = true;

  // Once paid, the old unpaid note no longer applies.
  const member = state.members.find((m) => m.id === memberId);
  if (member) {
    delete member.statusNote;
    delete member.statusTone;
  }

  const updated = {
    members: state.members,
    payments: state.payments,
    lastUpdated: Date.now(),
  };
  if (exists) {
    await updateDoc(ledgerRef, updated);
  } else {
    await setDoc(ledgerRef, { ...state, ...updated });
  }
}

export async function addMember(name) {
  const cleanName = name.trim();
  if (!cleanName) return;

  const { exists, state } = await readLedger();

  // Next free id like "m11", "m12", ...
  const used = new Set(state.members.map((m) => m.id));
  let n = state.members.length + 1;
  while (used.has("m" + n)) n += 1;

  state.members.push({ id: "m" + n, name: cleanName });

  const updated = {
    members: state.members,
    payments: state.payments,
    lastUpdated: Date.now(),
  };
  if (exists) {
    await updateDoc(ledgerRef, updated);
  } else {
    await setDoc(ledgerRef, { ...state, ...updated });
  }
}

// ---------- Manager auth ----------

// Subscribe to auth state. Calls back with the signed-in user or null.
// Returns the unsubscribe function.
export function subscribeAuth(onChange) {
  return onAuthStateChanged(auth, onChange);
}

export function signInManager() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

export function signOutManager() {
  return signOut(auth);
}

// Small helpers used by several screens.
export function isPaid(state, memberId, month = state.currentMonth) {
  return Boolean(state.payments?.[month]?.[memberId]);
}

export function formatMoney(amount) {
  return amount.toLocaleString("en-US");
}
