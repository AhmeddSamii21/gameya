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
  runTransaction,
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

function cacheLedger(ledger) {
  try {
    localStorage.setItem(LAST_LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // Storage failure must never break the app.
  }
}

// Last real ledger snapshot from localStorage, or null when missing/invalid.
export function loadCachedLedger() {
  try {
    const raw = localStorage.getItem(LAST_LEDGER_KEY);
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
export function subscribeLedger(onData, onError) {
  return onSnapshot(
    ledgerRef,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...seedState(), needsSetup: true });
      } else {
        const data = snap.data();
        cacheLedger(data);
        onData({ ...data, needsSetup: false });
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
async function mutateLedger(mutator) {
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ledgerRef);
    const exists = snap.exists();
    const state = exists ? snap.data() : seedState();
    const updates = mutator(state);
    if (!updates) return;
    if (exists) {
      tx.update(ledgerRef, { ...updates, lastUpdated: Date.now() });
    } else {
      tx.set(ledgerRef, { ...state, ...updates, lastUpdated: Date.now() });
    }
  });
}

export async function markPaid(memberId) {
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
  });
}

// Record an entered amount on top of what is already paid this month.
// The total is capped at the monthlyAmount; reaching it stores legacy
// true, anything less stores { amount } (a partial payment).
export async function recordPayment(memberId, enteredAmount) {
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
  });
  return outcome;
}

export async function addMember(name) {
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
  });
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
}) {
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
  });
}

export async function renameMember(id, name) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) throw new Error("اسم العضو ناقص");
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    member.name = cleanName;
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  });
}

// Set or clear a member's optional phone. Empty clears it.
export async function updateMemberPhone(id, phone) {
  const clean = typeof phone === "string" ? phone.trim() : "";
  if (!isValidPhoneInput(clean)) return false;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    if (clean) member.phone = clean;
    else delete member.phone;
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  });
  return true;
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

  await mutateLedger((state) => {
    const index = state.members.findIndex((m) => m.id === id);
    if (index === -1) throw new Error("العضو مش موجود");
    const target = index + delta;
    if (target < 0 || target >= state.members.length) return null;
    const [member] = state.members.splice(index, 1);
    state.members.splice(target, 0, member);
    return { members: state.members, log: withLog(state, logEntry("settings", { memberId: id })) };
  });
}

export async function deleteMember(id) {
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
  });
}

// Toggle the member's payment for the current month. Paying clears the
// member's status note/tone (like markPaid); unpaying clears nothing else.
export async function setPaid(id, paid) {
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
  });
}

// Toggle a member's payment for a past month (used by the history section
// on the schedule screen, where the manager backfills old months).
export async function setPaidForMonth(month, memberId, paid) {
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
  });
}

export async function advanceMonth() {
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
  });
  return result;
}

export async function resetLedger(startLabel) {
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
  const monthly = Number(state.monthlyAmount) || 0;
  return monthly > 0 && memberPaidAmount(state, memberId, month) >= monthly;
}

export function formatMoney(amount) {
  return amount.toLocaleString("en-US");
}

// Backup and restore ledger. Takes the ledger state explicitly (it used
// to read a free `state` variable that did not exist in this scope).
export function exportBackup(state) {
  const exportedAt = new Date().toISOString();
  return {
    exportedAt,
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
    },
  };
}

export async function restoreLedger(ledger) {
  // Strict validation
  if (
    !ledger ||
    typeof ledger !== "object" ||
    !ledger.ledger ||
    typeof ledger.ledger !== "object"
  ) {
    return false;
  }

  const { ledger: ledgerData } = ledger;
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
    };
  });

  return true;
}
