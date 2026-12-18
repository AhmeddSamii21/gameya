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

export const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

// The Arabic month after the given one, wrapping ديسمبر back to يناير.
export function getNextMonthLabel(label) {
  const index = ARABIC_MONTHS.indexOf(label);
  if (index === -1) return ARABIC_MONTHS[0];
  return ARABIC_MONTHS[(index + 1) % ARABIC_MONTHS.length];
}

function seedState() {
  return {
    name: "دفتر جمعية العيلة",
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

// Write a partial update based on a freshly read document and stamp
// lastUpdated. Existing documents get a partial updateDoc; the seed
// fallback (document still missing) is written in full with setDoc.
async function persistLedger(exists, state, updates) {
  const payload = { ...updates, lastUpdated: Date.now() };
  if (exists) {
    await updateDoc(ledgerRef, payload);
  } else {
    await setDoc(ledgerRef, { ...state, ...payload });
  }
}

function clearStatusNotes(members) {
  members.forEach((member) => {
    delete member.statusNote;
    delete member.statusTone;
  });
}

export async function updateSettings({
  name,
  monthlyAmount,
  currentMonth,
  currentMonthLabel,
}) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const amount = Number(monthlyAmount);
  const month = Number(currentMonth);
  const { exists, state } = await readLedger();
  if (!cleanName) throw new Error("اسم الدفتر ناقص");
  if (!Number.isFinite(amount) || amount < 1) throw new Error("المبلغ غير صالح");
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > state.members.length
  ) {
    throw new Error("رقم الشهر غير صالح");
  }
  if (!ARABIC_MONTHS.includes(currentMonthLabel)) {
    throw new Error("اسم الشهر غير صالح");
  }
  await persistLedger(exists, state, {
    name: cleanName,
    monthlyAmount: amount,
    currentMonth: month,
    currentMonthLabel,
  });
}

export async function renameMember(id, name) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) throw new Error("اسم العضو ناقص");
  const { exists, state } = await readLedger();
  const member = state.members.find((m) => m.id === id);
  if (!member) throw new Error("العضو مش موجود");
  member.name = cleanName;
  await persistLedger(exists, state, { members: state.members });
}

// direction: "up" moves the member one turn earlier, "down" one turn
// later. Numeric -1 / 1 are accepted too.
export async function moveMember(id, direction) {
  let delta = 0;
  if (direction === "up" || direction === "prev" || direction === -1) {
    delta = -1;
  } else if (direction === "down" || direction === "next" || direction === 1) {
    delta = 1;
  } else if (typeof direction === "number" && direction !== 0) {
    delta = Math.sign(direction);
  }
  if (!delta) throw new Error("اتجاه الحركة غير صالح");

  const { exists, state } = await readLedger();
  const index = state.members.findIndex((m) => m.id === id);
  if (index === -1) throw new Error("العضو مش موجود");
  const target = index + delta;
  if (target < 0 || target >= state.members.length) return;
  const [member] = state.members.splice(index, 1);
  state.members.splice(target, 0, member);
  await persistLedger(exists, state, { members: state.members });
}

export async function deleteMember(id) {
  const { exists, state } = await readLedger();
  const index = state.members.findIndex((m) => m.id === id);
  if (index === -1) throw new Error("العضو مش موجود");
  if (state.members.length <= 2) {
    throw new Error("لازم يفضل على الأقل عضوين في الجمعية");
  }
  state.members = state.members.filter((m) => m.id !== id);
  if (state.payments) {
    Object.keys(state.payments).forEach((monthKey) => {
      if (state.payments[monthKey]) delete state.payments[monthKey][id];
    });
  }
  // Keep the same person as the current receiver when an earlier turn
  // is removed, and never point past the new end of the order.
  let currentMonth = state.currentMonth;
  if (index < currentMonth - 1) currentMonth -= 1;
  if (currentMonth > state.members.length) currentMonth = state.members.length;
  if (currentMonth < 1) currentMonth = 1;
  await persistLedger(exists, state, {
    members: state.members,
    payments: state.payments || {},
    currentMonth,
  });
}

// Toggle the member's payment for the current month. Paying clears the
// member's status note/tone (like markPaid); unpaying clears nothing else.
export async function setPaid(id, paid) {
  const { exists, state } = await readLedger();
  const member = state.members.find((m) => m.id === id);
  if (!member) throw new Error("العضو مش موجود");
  const month = state.currentMonth;
  if (!state.payments) state.payments = {};
  if (!state.payments[month]) state.payments[month] = {};
  if (paid) {
    state.payments[month][id] = true;
    delete member.statusNote;
    delete member.statusTone;
  } else {
    delete state.payments[month][id];
  }
  await persistLedger(exists, state, {
    members: state.members,
    payments: state.payments,
  });
}

export async function advanceMonth() {
  const { exists, state } = await readLedger();
  if (state.currentMonth >= state.members.length) {
    throw new Error("دي آخر شهر في الجمعية");
  }
  const nextMonth = state.currentMonth + 1;
  const nextLabel = getNextMonthLabel(state.currentMonthLabel);
  clearStatusNotes(state.members);
  await persistLedger(exists, state, {
    currentMonth: nextMonth,
    currentMonthLabel: nextLabel,
    members: state.members,
  });
  return { currentMonth: nextMonth, currentMonthLabel: nextLabel };
}

export async function resetLedger(startLabel) {
  if (!ARABIC_MONTHS.includes(startLabel)) {
    throw new Error("اسم شهر البداية غير صالح");
  }
  const { exists, state } = await readLedger();
  clearStatusNotes(state.members);
  await persistLedger(exists, state, {
    currentMonth: 1,
    currentMonthLabel: startLabel,
    members: state.members,
    payments: {},
  });
  return { currentMonth: 1, currentMonthLabel: startLabel };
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
