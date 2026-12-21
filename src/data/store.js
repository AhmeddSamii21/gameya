// All data access lives here. The ledger lives in Firestore at
// ledgers/family, which is the single source of truth — the UI updates
// only come from the snapshot listener, never from local state edits.
// The UI never touches Firebase directly; only this file (and
// firebase.js for the db/auth instances) may import firebase.

import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  query,
  where,
  updateDoc,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
} from "firebase/auth";
import { db, auth } from "./firebase";

export const DEFAULT_LEDGER_ID = "family";

// A ledger id is lowercase letters/digits/dashes starting alphanumeric.
// Anything missing or invalid falls back to the family ledger, so every
// pre-existing family link (with no l= param) keeps working unchanged.
export function normalizeLedgerId(id) {
  if (typeof id !== "string") return DEFAULT_LEDGER_ID;
  const clean = id.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]*$/.test(clean) ? clean : DEFAULT_LEDGER_ID;
}

export function ledgerRefFor(ledgerId = DEFAULT_LEDGER_ID) {
  return doc(db, "ledgers", normalizeLedgerId(ledgerId));
}

export const MANAGER_EMAIL = "ahmedsamiiv@gmail.com";

// Unguessable member-link token (32 hex chars from crypto randomness).
export function generateMemberToken() {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const FREE_LIMIT_ERROR_CODE = "free-ledger-limit";
export const FREE_MEMBER_LIMIT_ERROR_CODE = "free-member-limit";
export const FREE_MEMBER_LIMIT = 10;

// «العيلة بلس» (Pro) manual pricing (Stage 22 addition): the chosen
// period is stored on the upgrade request, and approving stamps each
// ledger with planPeriod + planExpiresAt. An expired pro behaves as
// free for limits (see isPlanActive).
export const PLAN_PERIODS = {
  monthly: { amount: 49, days: 30 },
  annual: { amount: 490, days: 365 },
};
const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizePlanPeriod(period) {
  return period === "annual" ? "annual" : "monthly";
}

export function planPriceForPeriod(period) {
  return PLAN_PERIODS[normalizePlanPeriod(period)].amount;
}

// Pro is active when plan is "pro" and it has not expired. A missing
// planExpiresAt (legacy manual activations, e.g. the family ledger)
// never expires.
export function isPlanActive(entry, nowMs = Date.now()) {
  if (!entry || entry.plan !== "pro") return false;
  const expiresAt = createdAtMs(entry.planExpiresAt);
  return expiresAt === null || expiresAt > nowMs;
}

export function isPlanExpired(entry, nowMs = Date.now()) {
  if (!entry || entry.plan !== "pro") return false;
  const expiresAt = createdAtMs(entry.planExpiresAt);
  return expiresAt !== null && expiresAt <= nowMs;
}

// Claim the family ledger for Ahmed exactly once: only when it has no
// ownerUid yet. An existing ownerUid is never overwritten. Missing
// token/createdAt are filled in; plan becomes "pro" for the family.
export async function claimFamilyLedger(user) {
  if (!user || user.email !== MANAGER_EMAIL || !user.uid) return false;
  const ref = ledgerRefFor(DEFAULT_LEDGER_ID);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    if (!snap.exists()) {
      tx.set(ref, {
        ...seedState(),
        lastUpdated: now,
        ownerUid: user.uid,
        ownerEmail: user.email,
        createdAt: now,
        plan: "pro",
        memberToken: generateMemberToken(),
      });
      return true;
    }
    const data = snap.data() || {};
    if (data.ownerUid) return false;
    const updates = {
      ownerUid: user.uid,
      ownerEmail: user.email,
      plan: "pro",
      lastUpdated: now,
    };
    if (typeof data.memberToken !== "string" || !data.memberToken) {
      updates.memberToken = generateMemberToken();
    }
    if (typeof data.createdAt !== "number" && !data.createdAt) {
      updates.createdAt = now;
    }
    tx.update(ref, updates);
    return true;
  });
}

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
    dueMode: "none",
    dueDay: null,
    dueDate: null,
    lastUpdated: Date.now(),
    members: [
      { id: "m1", name: "محمد علي" },
      { id: "m2", name: "منى حسن" },
      { id: "m3", name: "كريم سمير" },
      { id: "m4", name: "هبة محمود" },
      { id: "m5", name: "عمر خالد" },
      { id: "m6", name: "داليا فؤاد" },
      { id: "m7", name: "مصطفى رضا" },
      { id: "m8", name: "نهى أشرف" },
      { id: "m9", name: "يوسف نبيل" },
      { id: "m10", name: "سارة إبراهيم" },
    ],
    payments: {
      4: { m1: true, m2: true, m4: true, m6: true, m7: true, m8: true, m9: true },
    },
    log: [],
  };
}

const LAST_LEDGER_KEY = "gameya-last-ledger";

function cacheKeyFor(ledgerId) {
  return `gameya-last-ledger-${normalizeLedgerId(ledgerId)}`;
}

function cacheLedger(ledger, ledgerId = DEFAULT_LEDGER_ID) {
  try {
    const raw = JSON.stringify(ledger);
    localStorage.setItem(cacheKeyFor(ledgerId), raw);
    // The family ledger also keeps the legacy key, so older builds and
    // the read fallback below keep seeing the same cached snapshot.
    if (normalizeLedgerId(ledgerId) === DEFAULT_LEDGER_ID) {
      localStorage.setItem(LAST_LEDGER_KEY, raw);
    }
  } catch {
    // Storage failure must never break the app.
  }
}

// Last real ledger snapshot from localStorage, or null when missing/invalid.
export function loadCachedLedger(ledgerId = DEFAULT_LEDGER_ID) {
  try {
    const id = normalizeLedgerId(ledgerId);
    let raw = localStorage.getItem(cacheKeyFor(id));
    if (!raw && id === DEFAULT_LEDGER_ID) raw = localStorage.getItem(LAST_LEDGER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.members) ||
      typeof parsed.currentMonth !== "number"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Listen to the ledger document. Calls onData(state) on every change and
// returns the unsubscribe function. If the document does not exist yet,
// onData receives the seed state with needsSetup: true (demo data) and
// nothing is written — visitors never create the document. Every real
// snapshot is also cached locally for offline viewing.
export function subscribeLedger(onData, onError, ledgerId = DEFAULT_LEDGER_ID) {
  const id = normalizeLedgerId(ledgerId);
  return onSnapshot(
    ledgerRefFor(id),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...seedState(), needsSetup: true });
      } else {
        const data = snap.data();
        cacheLedger(data, id);
        onData({ ...data, needsSetup: false });
      }
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

// Called only after the manager signs in. Creates the family document
// with the seed state if it still does not exist. Other ledgers are
// created explicitly through createLedger, never seeded from here.
export async function ensureSeeded(ledgerId = DEFAULT_LEDGER_ID) {
  if (normalizeLedgerId(ledgerId) !== DEFAULT_LEDGER_ID) return;
  const ref = ledgerRefFor(DEFAULT_LEDGER_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { ...seedState(), lastUpdated: Date.now() });
  }
}

// Amount actually paid for one payment entry: true (legacy full) counts
// as the whole monthlyAmount, {amount} counts that amount (clamped to
// 0..monthlyAmount), anything absent/invalid counts as 0.
export function paidAmount(value, monthlyAmount) {
  const monthly = Number(monthlyAmount) || 0;
  if (value === true) return monthly;
  if (value && typeof value === "object") {
    const amount = Number(value.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    return monthly > 0 ? Math.min(amount, monthly) : amount;
  }
  return 0;
}

export function memberPaidAmount(state, memberId, month = state.currentMonth) {
  return paidAmount(state.payments?.[month]?.[memberId], state.monthlyAmount);
}

// A member counts as paid only when the full instalment is covered.
export function isPartialPaid(state, memberId, month = state.currentMonth) {
  const amount = memberPaidAmount(state, memberId, month);
  return amount > 0 && amount < (Number(state.monthlyAmount) || 0);
}

// --- Member phones -------------------------------------------------------
// Empty is fine (means "no phone"); otherwise only digits, spaces, dashes
// and one leading + are allowed, with 10-15 digits in total.
export function isValidPhoneInput(phone) {
  if (phone === undefined || phone === null) return true;
  const clean = String(phone).trim();
  if (clean === "") return true;
  if (!/^\+?[\d\s-]+$/.test(clean)) return false;
  const digits = clean.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

// Digits only for wa.me: drop a leading 00 international prefix, or turn a
// leading national 0 into Egypt's 20 country code.
export function normalizePhone(phone) {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = "20" + digits.slice(1);
  return digits;
}

// --- Audit log -----------------------------------------------------------
function validLogEntries(log) {
  if (!Array.isArray(log)) return [];
  if (!log.every((e) => e && typeof e === "object" && !Array.isArray(e))) return [];
  return log.slice(-200);
}

function withLog(state, entry) {
  const log = validLogEntries(state.log);
  log.push(entry);
  return log.slice(-200);
}

function logEntry(action, extra = {}) {
  return { at: new Date().toISOString(), action, ...extra };
}

// Write inside a transaction, so the read and the write below are atomic:
// two quick writes cannot read the same old copy and overwrite each other.
// The mutator changes the given state and returns the fields to save,
// or null when there is nothing to save.
async function mutateLedger(mutator, ledgerId = DEFAULT_LEDGER_ID, { allowCreate = false } = {}) {
  const id = normalizeLedgerId(ledgerId);
  const ref = ledgerRefFor(id);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const exists = snap.exists();
    // The family ledger keeps its legacy create-from-seed behavior.
    // A missing non-family ledger is never silently seeded with family
    // demo data; only an explicit restore may create it.
    if (!exists && id !== DEFAULT_LEDGER_ID && !allowCreate) {
      throw new Error("الدفتر مش موجود");
    }
    const state = exists ? snap.data() : seedState();
    const updates = mutator(state);
    if (!updates) return;
    if (exists) {
      tx.update(ref, { ...updates, lastUpdated: Date.now() });
    } else {
      tx.set(ref, { ...state, ...updates, lastUpdated: Date.now() });
    }
  });
}

export async function markPaid(memberId, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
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

    return {
      members: state.members,
      payments: state.payments,
      log: withLog(state, logEntry("pay", { memberId, month, amount: state.monthlyAmount })),
    };
  }, ledgerId);
}

// Record an entered amount on top of what is already paid this month.
// The total is capped at the monthlyAmount; reaching it stores legacy
// true, anything less stores { amount } (a partial payment).
export async function recordPayment(memberId, enteredAmount, ledgerId = DEFAULT_LEDGER_ID) {
  const entered = Number(enteredAmount);
  if (!Number.isFinite(entered) || entered <= 0) return false;
  let outcome = false;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === memberId);
    if (!member) throw new Error("العضو مش موجود");
    const month = state.currentMonth;
    const monthly = Number(state.monthlyAmount) || 0;
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    const already = paidAmount(state.payments[month][memberId], monthly);
    let added = Math.min(entered, monthly - already);
    if (added <= 0) return null;
    const total = already + added;
    const full = total >= monthly;
    state.payments[month][memberId] = full ? true : { amount: total };
    if (full) {
      delete member.statusNote;
      delete member.statusTone;
    }
    outcome = true;
    return {
      members: state.members,
      payments: state.payments,
      log: withLog(
        state,
        logEntry(full ? "pay" : "partial", { memberId, month, amount: added }),
      ),
    };
  }, ledgerId);
  return outcome;
}

export async function addMember(name, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanName = name.trim();
  if (!cleanName) return;

  await mutateLedger((state) => {
    // Next free id like "m11", "m12", ...
    const used = new Set(state.members.map((m) => m.id));
    let n = state.members.length + 1;
    while (used.has("m" + n)) n += 1;

    const newId = "m" + n;
    state.members.push({ id: newId, name: cleanName });

    return {
      members: state.members,
      payments: state.payments,
      log: withLog(state, logEntry("member-add", { memberId: newId })),
    };
  }, ledgerId);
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
  dueMode,
  dueDay,
  dueDate,
}, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const amount = Number(monthlyAmount);
  const month = Number(currentMonth);
  if (!cleanName) throw new Error("اسم الدفتر ناقص");
  if (!Number.isFinite(amount) || amount < 1) throw new Error("المبلغ غير صالح");
  const cleanDueMode = dueMode === undefined ? "none" : dueMode;
  if (
    cleanDueMode !== "none" &&
    cleanDueMode !== "fixed" &&
    cleanDueMode !== "date"
  ) {
    throw new Error("ميعاد الاستحقاق غير صالح");
  }
  let cleanDueDay = null;
  let cleanDueDate = null;
  if (cleanDueMode === "fixed") {
    const day = Number(dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new Error("يوم الاستحقاق لازم يكون من 1 لـ 31");
    }
    cleanDueDay = day;
  } else if (cleanDueMode === "date") {
    if (typeof dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      throw new Error("اختار تاريخ الاستحقاق");
    }
    const [year, monthIdx, day] = dueDate.split("-").map(Number);
    const parsed = new Date(year, monthIdx - 1, day);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== monthIdx - 1 ||
      parsed.getDate() !== day
    ) {
      throw new Error("اختار تاريخ الاستحقاق");
    }
    cleanDueDate = dueDate;
  }
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 10 // will validate against actual state inside transaction
  ) {
    throw new Error("رقم الشهر غير صالح");
  }
  if (!ARABIC_MONTHS.includes(currentMonthLabel)) {
    throw new Error("اسم الشهر غير صالح");
  }
  await mutateLedger((state) => {
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > state.members.length
    ) {
      throw new Error("رقم الشهر غير صالح");
    }
    return {
      name: cleanName,
      monthlyAmount: amount,
      currentMonth: month,
      currentMonthLabel,
      dueMode: cleanDueMode,
      dueDay: cleanDueDay,
      dueDate: cleanDueDate,
      log: withLog(state, logEntry("settings", { month })),
    };
  }, ledgerId);
}

export async function renameMember(id, name, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) throw new Error("اسم العضو ناقص");
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    member.name = cleanName;
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  }, ledgerId);
}

// Set or clear a member's optional phone. Empty clears it.
export async function updateMemberPhone(id, phone, ledgerId = DEFAULT_LEDGER_ID) {
  const clean = typeof phone === "string" ? phone.trim() : "";
  if (!isValidPhoneInput(clean)) return false;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    if (clean) member.phone = clean;
    else delete member.phone;
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  }, ledgerId);
  return true;
}

// direction: "up" moves the member one turn earlier, "down" one turn
// later. Numeric -1 / 1 are accepted too.
export async function moveMember(id, direction, ledgerId = DEFAULT_LEDGER_ID) {
  let delta = 0;
  if (direction === "up" || direction === "prev" || direction === -1) {
    delta = -1;
  } else if (direction === "down" || direction === "next" || direction === 1) {
    delta = 1;
  } else if (typeof direction === "number" && direction !== 0) {
    delta = Math.sign(direction);
  }
  if (!delta) throw new Error("اتجاه الحركة غير صالح");

  await mutateLedger((state) => {
    const index = state.members.findIndex((m) => m.id === id);
    if (index === -1) throw new Error("العضو مش موجود");
    const target = index + delta;
    if (target < 0 || target >= state.members.length) return null;
    const [member] = state.members.splice(index, 1);
    state.members.splice(target, 0, member);
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  }, ledgerId);
}

export async function deleteMember(id, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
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
    return {
      members: state.members,
      payments: state.payments || {},
      currentMonth,
      log: withLog(state, logEntry("member-delete", { memberId: id })),
    };
  }, ledgerId);
}

// Toggle the member's payment for the current month. Paying clears the
// member's status note/tone (like markPaid); unpaying clears nothing else.
export async function setPaid(id, paid, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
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
    return {
      members: state.members,
      payments: state.payments,
      log: withLog(
        state,
        logEntry(paid ? "pay" : "undo", {
          memberId: id,
          month,
          ...(paid ? { amount: state.monthlyAmount } : {}),
        }),
      ),
    };
  }, ledgerId);
}

// Toggle a member's payment for a past month (used by the history section
// on the schedule screen, where the manager backfills old months).
export async function setPaidForMonth(month, memberId, paid, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month >= state.currentMonth
    ) {
      throw new Error("رقم الشهر غير صالح");
    }
    const member = state.members.find((m) => m.id === memberId);
    if (!member) throw new Error("العضو مش موجود");
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    if (paid) {
      state.payments[month][memberId] = true;
    } else {
      delete state.payments[month][memberId];
    }
    return {
      payments: state.payments,
      log: withLog(
        state,
        logEntry(paid ? "pay" : "undo", {
          memberId,
          month,
          ...(paid ? { amount: state.monthlyAmount } : {}),
        }),
      ),
    };
  }, ledgerId);
}

export async function advanceMonth(ledgerId = DEFAULT_LEDGER_ID) {
  let result;
  await mutateLedger((state) => {
    if (state.currentMonth >= state.members.length) {
      throw new Error("دي آخر شهر في الجمعية");
    }
    const nextMonth = state.currentMonth + 1;
    const nextLabel = getNextMonthLabel(state.currentMonthLabel);
    clearStatusNotes(state.members);
    result = {
      currentMonth: state.currentMonth + 1,
      currentMonthLabel: getNextMonthLabel(state.currentMonthLabel),
    };
    return {
      currentMonth: nextMonth,
      currentMonthLabel: nextLabel,
      members: state.members,
      dueMode: state.dueMode ?? "none",
      dueDay: state.dueDay ?? null,
      dueDate: state.dueMode === "date" ? null : state.dueDate ?? null,
      log: withLog(state, logEntry("advance", { month: nextMonth })),
    };
  }, ledgerId);
  return result;
}

export async function resetLedger(startLabel, ledgerId = DEFAULT_LEDGER_ID) {
  if (!ARABIC_MONTHS.includes(startLabel)) {
    throw new Error("اسم شهر البداية غير صالح");
  }
  await mutateLedger((state) => {
    clearStatusNotes(state.members);
    return {
      currentMonth: 1,
      currentMonthLabel: startLabel,
      members: state.members,
      payments: {},
      dueMode: state.dueMode ?? "none",
      dueDay: state.dueDay ?? null,
      dueDate: state.dueMode === "date" ? null : state.dueDate ?? null,
      log: withLog(state, logEntry("settings", { month: 1 })),
    };
  }, ledgerId);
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

export const signInUser = signInManager;

export function signOutManager() {
  return signOut(auth);
}

export const signOutUser = signOutManager;

// Small helpers used by several screens.
export function isPaid(state, memberId, month = state.currentMonth) {
  const monthly = Number(state.monthlyAmount) || 0;
  return monthly > 0 && memberPaidAmount(state, memberId, month) >= monthly;
}

export function formatMoney(amount) {
  return amount.toLocaleString("en-US");
}

// Backup and restore ledger. Takes the ledger state explicitly (it used
// to read a free `state` variable that did not exist in this scope).
export function exportBackup(state, ledgerId = DEFAULT_LEDGER_ID) {
  const exportedAt = new Date().toISOString();
  return {
    exportedAt,
    ledgerId: normalizeLedgerId(ledgerId),
    ledger: {
      name: state.name,
      monthlyAmount: state.monthlyAmount,
      currentMonth: state.currentMonth,
      currentMonthLabel: state.currentMonthLabel,
      dueMode: state.dueMode,
      dueDay: state.dueDay,
      dueDate: state.dueDate,
      members: state.members,
      payments: state.payments,
      log: validLogEntries(state.log),
      announcement: typeof state.announcement === "string" ? state.announcement : "",
      coManagerEmails: normalizeCoManagerEmails(state.coManagerEmails),
    },
  };
}

export async function restoreLedger(ledger, ledgerId = DEFAULT_LEDGER_ID) {
  // Strict validation. Accepts both the full backup file ({ledger: ...})
  // and the bare ledger object. Whatever id the backup came from, the
  // content is written into the currently selected ledger doc, which
  // keeps its own id.
  if (!ledger || typeof ledger !== "object") {
    return false;
  }

  const ledgerData =
    ledger.ledger && typeof ledger.ledger === "object" ? ledger.ledger : ledger;
  if (
    !ledgerData.name ||
    typeof ledgerData.name !== "string" ||
    !ledgerData.monthlyAmount ||
    typeof ledgerData.monthlyAmount !== "number" ||
    ledgerData.monthlyAmount < 1 ||
    !Array.isArray(ledgerData.members) ||
    ledgerData.members.length < 2 ||
    !ledgerData.members.every((m) => m && typeof m.id === "string" && typeof m.name === "string") ||
    !Number.isInteger(ledgerData.currentMonth) ||
    ledgerData.currentMonth < 1 ||
    ledgerData.currentMonth > ledgerData.members.length ||
    typeof ledgerData.currentMonthLabel !== "string" ||
    !ledgerData.payments ||
    typeof ledgerData.payments !== "object"
  ) {
    return false;
  }

  // Members keep any extra fields (status notes), but a phone only
  // survives when it is a string.
  const members = ledgerData.members.map((m) => {
    const clean = { ...m };
    if (typeof clean.phone !== "string") delete clean.phone;
    return clean;
  });
  // Keep the backup's log only when it is an array of objects; anything
  // else (or a missing log) becomes []. The restore itself is then logged.
  const restoredLog = validLogEntries(ledgerData.log);
  restoredLog.push(logEntry("restore", { month: ledgerData.currentMonth }));

  await mutateLedger((_state) => {
    return {
      name: ledgerData.name,
      monthlyAmount: ledgerData.monthlyAmount,
      currentMonth: ledgerData.currentMonth,
      currentMonthLabel: ledgerData.currentMonthLabel,
      dueMode: ledgerData.dueMode || "none",
      dueDay: ledgerData.dueDay || null,
      dueDate: ledgerData.dueDate || null,
      members,
      payments: ledgerData.payments,
      log: restoredLog.slice(-200),
      announcement: typeof ledgerData.announcement === "string" ? ledgerData.announcement.slice(0, 1000) : "",
      coManagerEmails: normalizeCoManagerEmails(ledgerData.coManagerEmails),
    };
  }, ledgerId, { allowCreate: true });

  return true;
}

// --- Multiple ledgers ------------------------------------------------------

function generatedLedgerId(name) {
  const slug = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");
  const base = slug || "ledger";
  const rand = Math.random().toString(36).slice(2, 8);
  return `${base}-${rand}`;
}

// Every doc in the ledgers collection: id, name, members count and the
// current month. Throws when the rules do not allow listing yet; the UI
// shows a graceful error state in that case.
export async function listLedgers() {
  const snap = await getDocs(collection(db, "ledgers"));
  const ledgers = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      name: typeof data.name === "string" && data.name ? data.name : d.id,
      membersCount: Array.isArray(data.members) ? data.members.length : 0,
      currentMonth: typeof data.currentMonth === "number" ? data.currentMonth : 1,
      currentMonthLabel:
        typeof data.currentMonthLabel === "string" ? data.currentMonthLabel : "",
    };
  });
  ledgers.sort((a, b) => {
    if (a.id === DEFAULT_LEDGER_ID) return -1;
    if (b.id === DEFAULT_LEDGER_ID) return 1;
    return a.name.localeCompare(b.name);
  });
  return ledgers;
}

// Ledgers owned by one user (ownerUid == uid). This is the "جمعياتي"
// list; it never returns other users' ledgers.
export async function listMyLedgers(uid) {
  if (!uid) return [];
  const snap = await getDocs(
    query(collection(db, "ledgers"), where("ownerUid", "==", uid)),
  );
  const ledgers = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      name: typeof data.name === "string" && data.name ? data.name : d.id,
      membersCount: Array.isArray(data.members) ? data.members.length : 0,
      currentMonth: typeof data.currentMonth === "number" ? data.currentMonth : 1,
      currentMonthLabel:
        typeof data.currentMonthLabel === "string" ? data.currentMonthLabel : "",
      ownerUid: typeof data.ownerUid === "string" ? data.ownerUid : "",
      ownerEmail: typeof data.ownerEmail === "string" ? data.ownerEmail : "",
      plan: typeof data.plan === "string" ? data.plan : "free",
      planPeriod: normalizePlanPeriod(data.planPeriod),
      planExpiresAt: createdAtMs(data.planExpiresAt),
    };
  });
  ledgers.sort((a, b) => {
    if (a.id === DEFAULT_LEDGER_ID) return -1;
    if (b.id === DEFAULT_LEDGER_ID) return 1;
    return a.name.localeCompare(b.name);
  });
  return ledgers;
}

// Parse a members-count input: Arabic-Indic (٠-٩) and Persian (۰-٩)
// digits are converted to ASCII first, so the count is the same no
// matter which keyboard/layout produced it. Returns null when invalid.
export function parseLedgerMembersCount(value) {
  const ascii = String(value ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  if (ascii === "") return null;
  const n = Number(ascii);
  return Number.isInteger(n) && n >= 2 && n <= 30 ? n : null;
}

// Validate then create a new ledger doc with seeded members عضو 1..N.
// Requires sign-in; the doc is stamped with ownerUid/ownerEmail/
// createdAt/plan:"free"/memberToken. Free plan allows one owned ledger
// (a "pro" owned ledger lifts the limit) — throws FREE_LIMIT_ERROR_CODE.
// Returns the generated id. Throws before writing anything when invalid
// or when no unique id could be found.
export async function createLedger({ name, monthlyAmount, membersCount, firstMonthLabel, memberNames, dueDay }) {
  const owner = auth.currentUser;
  if (!owner) {
    const err = new Error("الخطة المجانية جمعية واحدة — رقّي خطتك");
    err.code = "auth-required";
    throw err;
  }
  const owned = await listMyLedgers(owner.uid);
  const isPro = owned.some((entry) => isPlanActive(entry));
  if (!isPro && owned.length >= 1) {
    const err = new Error("الخطة المجانية جمعية واحدة — رقّي خطتك");
    err.code = FREE_LIMIT_ERROR_CODE;
    throw err;
  }
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) throw new Error("اسم الدفتر ناقص");
  const amount = Number(monthlyAmount);
  if (!Number.isFinite(amount) || amount < 1) throw new Error("المبلغ غير صالح");
  const count = parseLedgerMembersCount(membersCount);
  if (count === null) {
    throw new Error("عدد الأعضاء غير صالح");
  }
  if (!isPro && count > FREE_MEMBER_LIMIT) {
    const err = new Error("الخطة المجانية لحد 10 أعضاء — رقّي خطتك");
    err.code = FREE_MEMBER_LIMIT_ERROR_CODE;
    throw err;
  }
  if (!ARABIC_MONTHS.includes(firstMonthLabel)) throw new Error("اسم الشهر غير صالح");

  let cleanDueMode = "none";
  let cleanDueDay = null;
  if (dueDay !== undefined && dueDay !== null && dueDay !== "") {
    const day = Number(dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new Error("يوم الاستحقاق غير صالح");
    }
    cleanDueMode = "fixed";
    cleanDueDay = day;
  }

  const cleanNames = Array.isArray(memberNames)
    ? memberNames.map((n) => (typeof n === "string" ? n.trim() : ""))
    : [];
  const members = [];
  for (let i = 1; i <= count; i += 1) {
    members.push({ id: `m${i}`, name: cleanNames[i - 1] || `عضو ${i}` });
  }
  if (members.length !== count) throw new Error("عدد الأعضاء غير صالح");
  const docData = {
    name: cleanName,
    monthlyAmount: amount,
    currentMonth: 1,
    currentMonthLabel: firstMonthLabel,
    dueMode: cleanDueMode,
    dueDay: cleanDueDay,
    dueDate: null,
    lastUpdated: Date.now(),
    members,
    payments: {},
    log: [],
    ownerUid: owner.uid,
    ownerEmail: owner.email || "",
    createdAt: Date.now(),
    plan: "free",
    memberToken: generateMemberToken(),
  };

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const id = generatedLedgerId(cleanName);
    if (id === DEFAULT_LEDGER_ID) continue;
    const ref = ledgerRefFor(id);
    const existing = await getDoc(ref);
    if (existing.exists()) continue;
    await setDoc(ref, docData);
    // Post-write guard: re-read the created doc and verify it really
    // holds the requested number of members before reporting success.
    const verifySnap = await getDoc(ref);
    const actualCount = verifySnap.exists()
      ? verifySnap.data().members?.length
      : undefined;
    if (actualCount !== count) throw new Error("عدد الأعضاء غير صالح");
    return id;
  }
  throw new Error("تعذّر إنشاء الدفتر");
}

// One ledger doc by id (full data incl. memberToken), or null. Used by
// the onboarding share screen to build each member's personal link.
export async function getLedgerById(ledgerId) {
  const snap = await getDoc(ledgerRefFor(ledgerId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function deleteLedger(ledgerId) {
  await deleteDoc(ledgerRefFor(ledgerId));
}

// --- Push subscriptions ----------------------------------------------------
// One doc per device token, keyed by sha256(token) so the token itself is
// never the document id. The daily sender (scripts/send-reminders.mjs)
// reads these with a service account; the rules file only lets anyone
// create/update a well-formed doc and restricts read/delete to the manager.

export async function savePushSubscription(subId, data) {
  await setDoc(doc(db, "subscriptions", subId), data);
}

export async function deletePushSubscription(subId) {
  await deleteDoc(doc(db, "subscriptions", subId));
}

// --- Owner admin + upgrade requests (Stage 22) ----------------------------
// Manual plan activation: the owner (ahmedsamiiv@gmail.com) lists every
// ledger, flips a ledger's plan field (with an audit-log note), and
// approves/rejects upgrade requests. Nothing here is reachable by other
// users in the UI; the matching rules live in firestore.rules (publish
// them separately — see README).

function createdAtMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object") {
    if (typeof value.toDate === "function") {
      const date = value.toDate();
      return date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : null;
    }
    if (typeof value.seconds === "number") return value.seconds * 1000;
  }
  if (typeof value === "string" && value.trim()) {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

// Every ledger for the admin table, newest first (missing createdAt last).
export async function listAllLedgersAdmin() {
  const snap = await getDocs(collection(db, "ledgers"));
  const ledgers = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      name: typeof data.name === "string" && data.name ? data.name : d.id,
      ownerUid: typeof data.ownerUid === "string" ? data.ownerUid : "",
      ownerEmail: typeof data.ownerEmail === "string" ? data.ownerEmail : "",
      plan: data.plan === "pro" ? "pro" : "free",
      planPeriod: normalizePlanPeriod(data.planPeriod),
      planExpiresAt: createdAtMs(data.planExpiresAt),
      membersCount: Array.isArray(data.members) ? data.members.length : 0,
      currentMonth: typeof data.currentMonth === "number" ? data.currentMonth : 1,
      currentMonthLabel:
        typeof data.currentMonthLabel === "string" ? data.currentMonthLabel : "",
      createdAt: createdAtMs(data.createdAt),
    };
  });
  ledgers.sort((a, b) => {
    if (a.createdAt === null && b.createdAt === null) return a.name.localeCompare(b.name);
    if (a.createdAt === null) return 1;
    if (b.createdAt === null) return -1;
    return b.createdAt - a.createdAt;
  });
  return ledgers;
}

// Flip one ledger's plan. Writes only plan (+ planPeriod/planExpiresAt
// when given or defaulted), log (audit note) and lastUpdated (added by
// mutateLedger) — no other field changes. Activating pro defaults to a
// monthly period expiring in 30 days; approving a request passes the
// requested period/expiry explicitly, which also renews an expired pro.
export async function setLedgerPlanAdmin(ledgerId, plan, { period, expiresAt } = {}) {
  const next = plan === "pro" ? "pro" : "free";
  const cleanPeriod = normalizePlanPeriod(period);
  const cleanExpiresAt =
    typeof expiresAt === "number" && Number.isFinite(expiresAt)
      ? expiresAt
      : Date.now() + PLAN_PERIODS[cleanPeriod].days * DAY_MS;
  await mutateLedger((state) => {
    const currentExpiresAt = createdAtMs(state.planExpiresAt);
    const alreadyPro =
      state.plan === "pro" &&
      (currentExpiresAt === null || currentExpiresAt > Date.now()) &&
      normalizePlanPeriod(state.planPeriod) === cleanPeriod;
    if (next === "pro" && alreadyPro && typeof expiresAt !== "number") return null;
    if (
      next === "free" &&
      state.plan !== "pro" &&
      currentExpiresAt === null &&
      state.planPeriod == null
    ) {
      return null;
    }
    return {
      plan: next,
      planPeriod: next === "pro" ? cleanPeriod : null,
      planExpiresAt: next === "pro" ? cleanExpiresAt : null,
      log: withLog(state, logEntry(next === "pro" ? "plan-pro" : "plan-free", { plan: next })),
    };
  }, ledgerId);
}

// Push subscription count for the admin stats, or null when unreadable
// (rules not published yet / signed out) so the UI can show "غير متاح".
export async function countPushSubscriptionsAdmin() {
  try {
    const snap = await getDocs(collection(db, "subscriptions"));
    return snap.size;
  } catch {
    return null;
  }
}

// --- Upgrade requests -------------------------------------------------------
// One doc per requesting user: upgradeRequests/{uid}. Created by the
// signed-in user themselves with status "pending"; only the admin reads
// or updates them (see firestore.rules).

export async function createUpgradeRequest({ ledgerId, period } = {}) {
  const user = auth.currentUser;
  if (!user) {
    const err = new Error("سجّل دخول الأول");
    err.code = "auth-required";
    throw err;
  }
  const cleanPeriod = normalizePlanPeriod(period);
  const data = {
    email: user.email || "",
    createdAt: Date.now(),
    status: "pending",
    period: cleanPeriod,
    amount: PLAN_PERIODS[cleanPeriod].amount,
  };
  const cleanLedgerId = typeof ledgerId === "string" ? normalizeLedgerId(ledgerId) : "";
  if (cleanLedgerId) data.ledgerId = cleanLedgerId;
  await setDoc(doc(db, "upgradeRequests", user.uid), data);
  return true;
}

export async function listUpgradeRequestsAdmin() {
  const snap = await getDocs(collection(db, "upgradeRequests"));
  const requests = snap.docs.map((d) => {
    const data = d.data() || {};
    return {
      id: d.id,
      email: typeof data.email === "string" ? data.email : "",
      ledgerId: typeof data.ledgerId === "string" ? data.ledgerId : "",
      createdAt: createdAtMs(data.createdAt),
      status: typeof data.status === "string" ? data.status : "pending",
      // Legacy requests (before period pricing) fall back to monthly/49.
      period: normalizePlanPeriod(data.period),
      amount:
        typeof data.amount === "number" && Number.isFinite(data.amount)
          ? data.amount
          : planPriceForPeriod(data.period),
    };
  });
  requests.sort((a, b) => {
    if (a.createdAt === null && b.createdAt === null) return a.email.localeCompare(b.email);
    if (a.createdAt === null) return 1;
    if (b.createdAt === null) return -1;
    return b.createdAt - a.createdAt;
  });
  return requests;
}

export async function setUpgradeRequestStatusAdmin(uid, status) {
  const next = status === "approved" || status === "rejected" ? status : "pending";
  await updateDoc(doc(db, "upgradeRequests", uid), { status: next });
}

// Approve: every ledger owned by the requesting user becomes pro for
// the requested period (30 days monthly / 365 annual, each with its own
// audit note), then the request is marked approved.
export async function approveUpgradeRequestAdmin(request) {
  const uid = request?.id || request?.uid || "";
  if (!uid) throw new Error("طلب الترقية ناقص");
  const period = normalizePlanPeriod(request?.period);
  const expiresAt = Date.now() + PLAN_PERIODS[period].days * DAY_MS;
  const owned = await listMyLedgers(uid);
  for (const entry of owned) {
    await setLedgerPlanAdmin(entry.id, "pro", { period, expiresAt });
  }
  await setUpgradeRequestStatusAdmin(uid, "approved");
}

export async function rejectUpgradeRequestAdmin(request) {
  const uid = request?.id || request?.uid || "";
  if (!uid) throw new Error("طلب الترقية ناقص");
  await setUpgradeRequestStatusAdmin(uid, "rejected");
}

// --- Stage 23: member claims, swaps, co-managers, announcement -----------

export const MAX_RECEIPT_DATA_URL_LENGTH = 700 * 1024;

export function paymentClaimId(ledgerId, memberId, month) {
  return `${normalizeLedgerId(ledgerId)}_${memberId}_${month}`;
}

export function paymentClaimRefFor(ledgerId, memberId, month) {
  return doc(db, "paymentClaims", paymentClaimId(ledgerId, memberId, month));
}

export function normalizeCoManagerEmails(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const email = raw.trim().toLowerCase();
    if (email && email.includes("@") && !out.includes(email)) out.push(email);
  }
  return out;
}

export function isCoManagerEmail(state, email) {
  if (!state || !email) return false;
  return normalizeCoManagerEmails(state.coManagerEmails).includes(String(email).trim().toLowerCase());
}

export function isOwnerOrCoManager(state, user) {
  if (!state || !user) return false;
  if (state.ownerUid && user.uid === state.ownerUid) return true;
  return isCoManagerEmail(state, user.email);
}

function normalizeClaimDoc(d) {
  const data = d.data() || {};
  return {
    id: d.id,
    ledgerId: typeof data.ledgerId === "string" ? data.ledgerId : "",
    memberId: typeof data.memberId === "string" ? data.memberId : "",
    month: typeof data.month === "number" ? data.month : 0,
    amount: typeof data.amount === "number" ? data.amount : 0,
    approvedAmount: typeof data.approvedAmount === "number" ? data.approvedAmount : null,
    status: typeof data.status === "string" ? data.status : "pending",
    createdAt: createdAtMs(data.createdAt),
    reviewedAt: createdAtMs(data.reviewedAt),
    receipt: typeof data.receipt === "string" ? data.receipt : "",
  };
}

// Compress a receipt image client-side: longest side 1200px, JPEG,
// stepping quality down until the data URL is under the size cap.
export async function compressReceiptImage(file) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    const err = new Error("صورة غير صالحة");
    err.code = "receipt-invalid";
    throw err;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("صورة غير صالحة"));
      el.src = url;
    });
    const scale = Math.min(1, 1200 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length < MAX_RECEIPT_DATA_URL_LENGTH) return dataUrl;
    }
    const err = new Error("صورة الإيصال كبيرة");
    err.code = "receipt-too-large";
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Create (or, after a rejection, replace) the claim for one member/month.
// A pending/approved claim is never overwritten. The rules allow this
// unauthenticated create with exact fields only: a member token cannot be
// validated server-side, so the amount cap is enforced against the ledger
// doc in the rules (soft) and again here via the caller's remaining amount.
export async function createPaymentClaim({ ledgerId, memberId, month, amount, receipt }) {
  const id = normalizeLedgerId(ledgerId);
  const cleanMonth = Number(month);
  const cleanAmount = Number(amount);
  if (!memberId || !Number.isInteger(cleanMonth) || cleanMonth < 1) throw new Error("طلب الدفع غير صالح");
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) throw new Error("المبلغ غير صالح");
  if (receipt !== undefined && receipt !== null && receipt !== "") {
    if (typeof receipt !== "string" || !receipt.startsWith("data:image/jpeg") || receipt.length >= MAX_RECEIPT_DATA_URL_LENGTH) {
      const err = new Error("صورة الإيصال كبيرة");
      err.code = "receipt-too-large";
      throw err;
    }
  }
  const ref = paymentClaimRefFor(id, memberId, cleanMonth);
  const existing = await getDoc(ref);
  if (existing.exists() && existing.data()?.status !== "rejected") return false;
  const data = {
    ledgerId: id,
    memberId,
    month: cleanMonth,
    amount: cleanAmount,
    status: "pending",
    createdAt: Date.now(),
  };
  if (receipt) data.receipt = receipt;
  await setDoc(ref, data);
  return true;
}

export function subscribePaymentClaim(ledgerId, memberId, month, onData, onError) {
  if (!memberId || !Number.isInteger(Number(month))) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    paymentClaimRefFor(ledgerId, memberId, Number(month)),
    (snap) => onData(snap.exists() ? normalizeClaimDoc(snap) : null),
    (error) => { if (onError) onError(error); },
  );
}

export function subscribePendingPaymentClaims(ledgerId, onData, onError) {
  const id = normalizeLedgerId(ledgerId);
  return onSnapshot(
    query(collection(db, "paymentClaims"), where("ledgerId", "==", id), where("status", "==", "pending")),
    (snap) => {
      const claims = snap.docs.map(normalizeClaimDoc);
      claims.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
      onData(claims);
    },
    (error) => { if (onError) onError(error); },
  );
}

// Approve a claim and record the payment (full or partial for the claim's
// month) in one transaction, with an audit-log entry on the ledger.
export async function approvePaymentClaim(claim, approvedAmount) {
  const id = normalizeLedgerId(claim?.ledgerId);
  const memberId = claim?.memberId;
  const month = Number(claim?.month);
  const entered = Number(approvedAmount);
  if (!memberId || !Number.isInteger(month) || month < 1 || !Number.isFinite(entered) || entered <= 0) {
    throw new Error("طلب الدفع غير صالح");
  }
  const ledgerRef = ledgerRefFor(id);
  const claimRef = paymentClaimRefFor(id, memberId, month);
  await runTransaction(db, async (tx) => {
    const [ledgerSnap, claimSnap] = await Promise.all([tx.get(ledgerRef), tx.get(claimRef)]);
    if (!ledgerSnap.exists() || !claimSnap.exists()) throw new Error("طلب الدفع غير موجود");
    const state = ledgerSnap.data();
    const member = (state.members || []).find((m) => m.id === memberId);
    if (!member) throw new Error("العضو مش موجود");
    const monthly = Number(state.monthlyAmount) || 0;
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    const already = paidAmount(state.payments[month][memberId], monthly);
    const added = Math.max(0, Math.min(entered, monthly - already));
    const total = already + added;
    const full = monthly > 0 && total >= monthly;
    state.payments[month][memberId] = full ? true : { amount: total };
    if (full) {
      delete member.statusNote;
      delete member.statusTone;
    }
    tx.update(ledgerRef, {
      members: state.members,
      payments: state.payments,
      log: withLog(state, logEntry("claim-approve", { memberId, month, amount: added })),
      lastUpdated: Date.now(),
    });
    tx.update(claimRef, { status: "approved", approvedAmount: added, reviewedAt: Date.now() });
  });
  return true;
}

export async function rejectPaymentClaim(claim) {
  const id = normalizeLedgerId(claim?.ledgerId);
  await updateDoc(paymentClaimRefFor(id, claim?.memberId, Number(claim?.month)), {
    status: "rejected",
    reviewedAt: Date.now(),
  });
  return true;
}

export async function swapMemberTurns(firstId, secondId, ledgerId = DEFAULT_LEDGER_ID) {
  if (!firstId || !secondId || firstId === secondId) throw new Error("اختر عضوين مختلفين");
  await mutateLedger((state) => {
    const a = state.members.findIndex((m) => m.id === firstId);
    const b = state.members.findIndex((m) => m.id === secondId);
    if (a === -1 || b === -1) throw new Error("العضو مش موجود");
    [state.members[a], state.members[b]] = [state.members[b], state.members[a]];
    return {
      members: state.members,
      log: withLog(state, logEntry("swap-turns", { memberId: firstId, otherMemberId: secondId })),
    };
  }, ledgerId);
}

export async function setAnnouncement(text, ledgerId = DEFAULT_LEDGER_ID) {
  const clean = typeof text === "string" ? text.trim().slice(0, 1000) : "";
  await mutateLedger((state) => ({
    announcement: clean,
    log: withLog(state, logEntry("announcement", {})),
  }), ledgerId);
  return true;
}

export async function setCoManagerEmails(emails, ledgerId = DEFAULT_LEDGER_ID) {
  const clean = normalizeCoManagerEmails(emails);
  // Reject any malformed entry instead of silently dropping it.
  if (Array.isArray(emails) && emails.some((e) => typeof e === "string" && e.trim() && !e.trim().toLowerCase().includes("@"))) {
    const err = new Error("بريد غير صالح");
    err.code = "invalid-co-manager-email";
    throw err;
  }
  await mutateLedger((state) => ({
    coManagerEmails: clean,
    log: withLog(state, logEntry("co-manager", {})),
  }), ledgerId);
  return true;
}
