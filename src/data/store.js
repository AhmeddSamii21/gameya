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
    season: "none",
    seasonDeferDays: 0,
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
    drawLog: [],
    emergency: { enabled: false, monthlyPerMember: 0, balance: 0, entries: [] },
    honours: [],
    payoutSplits: [],
    currencyMode: "EGP",
    currencyRate: null,
    currencyRateUpdatedAt: null,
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
// as the cap passed in, {amount} counts that amount (clamped to the cap
// plus any stored late fee), anything absent/invalid counts as 0.
export function paidAmount(value, capAmount) {
  const cap = Number(capAmount) || 0;
  if (value === true) return cap;
  if (value && typeof value === "object") {
    const amount = Number(value.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const fee = Number(value.lateFee) || 0;
    const limit = cap + fee;
    return limit > 0 ? Math.min(amount, limit) : amount;
  }
  return 0;
}

// --- Stage 27: ledger currency mode (EGP default / USD / GOLD_GRAM) --------
// monthlyAmount and every stored amount stay in the ledger's BASE unit
// (جنيه / دولار / جرام دهب). currencyRate + currencyRateUpdatedAt are
// entered manually by the owner (EGP per base unit) — never fetched.
// EGP ledgers store no rate and render exactly as before.
export const CURRENCY_MODES = ["EGP", "USD", "GOLD_GRAM"];

export function normalizeCurrencyMode(value) {
  return value === "USD" || value === "GOLD_GRAM" ? value : "EGP";
}

function validRateDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d
    ? value
    : null;
}

export function normalizeCurrencyConfig(source) {
  const mode = normalizeCurrencyMode(source?.currencyMode);
  if (mode === "EGP") return { mode, rate: null, rateUpdatedAt: null };
  // Accepts both the ledger fields (currencyRate/…) and payment-entry
  // snapshots (rate/rateUpdatedAt).
  const rate = Number(source?.currencyRate ?? source?.rate);
  return {
    mode,
    rate: Number.isFinite(rate) && rate > 0 ? rate : null,
    rateUpdatedAt: validRateDate(source?.currencyRateUpdatedAt ?? source?.rateUpdatedAt),
  };
}

// Rate snapshot stamped onto a payment entry at recording time, so a
// later rate change never rewrites recorded history. EGP: no fields.
export function currencySnapshot(state) {
  const cfg = normalizeCurrencyConfig(state);
  if (cfg.mode === "EGP" || cfg.rate === null) return {};
  return {
    currencyMode: cfg.mode,
    rate: cfg.rate,
    rateUpdatedAt: cfg.rateUpdatedAt,
  };
}

// Snapshot config stored on a payment entry (or a pay log row), or null
// when the entry predates snapshots / is EGP.
export function entryCurrencyConfig(entry) {
  if (!entry || typeof entry !== "object") return null;
  const cfg = normalizeCurrencyConfig(entry);
  return cfg.mode === "EGP" ? null : cfg;
}

// --- Stage 24: half shares, late fees, auction ---------------------------
// A member's share is 1 (missing/invalid = full, old ledgers unchanged)
// or 0.5. Base due = monthlyAmount * share. The payout pot is the sum of
// every member's base due (Sum of monthlyAmount * share), less any auction
// discount when the recipient is this month's auction winner.

export function memberShare(member) {
  return member && Number(member.share) === 0.5 ? 0.5 : 1;
}

function resolveMember(state, memberOrId) {
  if (!state || !Array.isArray(state.members)) return null;
  if (memberOrId && typeof memberOrId === "object") return memberOrId;
  return state.members.find((m) => m.id === memberOrId) || null;
}

export function memberBaseDue(state, memberOrId) {
  const monthly = Number(state?.monthlyAmount) || 0;
  return monthly * memberShare(resolveMember(state, memberOrId));
}

// --- Stage 28: Ramadan/Eid season mode ------------------------------------
// season is "none" | "ramadan" | "eid" (legacy seasonMode also accepted) and
// seasonDeferDays (legacy deferDays) is an integer 0-30. When a season is
// active, the effective due date shifts later by deferDays days for
// reminders, late fees, forecasts and anomaly checks. Recorded payments
// are never rewritten. With season "none" the shift is 0 and every
// calculation renders exactly as before.
export const SEASON_MODES = ["none", "ramadan", "eid"];

export function normalizeSeasonConfig(source) {
  const rawMode = source?.season ?? source?.seasonMode;
  const mode = SEASON_MODES.includes(rawMode) ? rawMode : "none";
  const rawDays = source?.seasonDeferDays ?? source?.deferDays;
  const days = Number(rawDays);
  const deferDays =
    mode !== "none" && Number.isInteger(days) && days >= 0 && days <= 30 ? days : 0;
  return { mode, deferDays };
}

export function seasonDeferDaysFor(state) {
  return normalizeSeasonConfig(state).deferDays;
}

export function isSeasonActive(state) {
  return normalizeSeasonConfig(state).mode !== "none";
}

export function computeDueDate(state, today = new Date()) {
  if (!state || !today || Number.isNaN(today.getTime())) return null;
  let due = null;
  if (state.dueMode === "fixed") {
    const day = Number(state.dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    due = new Date(today.getFullYear(), today.getMonth(), Math.min(day, lastDay));
  } else if (state.dueMode === "date" && typeof state.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(state.dueDate)) {
    const [year, monthIdx, day] = state.dueDate.split("-").map(Number);
    const parsed = new Date(year, monthIdx - 1, day);
    if (parsed.getFullYear() !== year || parsed.getMonth() !== monthIdx - 1 || parsed.getDate() !== day) return null;
    due = parsed;
  }
  if (!due) return null;
  const shift = seasonDeferDaysFor(state);
  if (shift > 0) due = new Date(due.getFullYear(), due.getMonth(), due.getDate() + shift);
  return due;
}

export function normalizeLateFee(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { enabled: false, amount: 0, graceDays: 0 };
  }
  const amount = Number(value.amount);
  const grace = Number(value.graceDays);
  return {
    enabled: value.enabled === true,
    amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
    graceDays: Number.isInteger(grace) && grace >= 0 && grace <= 365 ? grace : 0,
  };
}

// Late fee only ever applies to the current month (never retroactive to
// past months): past the due date by more than graceDays.
export function applicableLateFee(state, month = state?.currentMonth, today = new Date()) {
  if (!state || month !== state.currentMonth) return 0;
  const cfg = normalizeLateFee(state.lateFee);
  if (!cfg.enabled || cfg.amount <= 0) return 0;
  const due = computeDueDate(state, today);
  if (!due) return 0;
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.round((todayMidnight - due) / (1000 * 60 * 60 * 24));
  return diffDays > cfg.graceDays ? cfg.amount : 0;
}

export function memberDueAmount(state, memberOrId, month = state?.currentMonth, _today) {
  const member = resolveMember(state, memberOrId);
  const base = memberBaseDue(state, member);
  const entry = member ? state.payments?.[month]?.[member.id] : undefined;
  let fee = 0;
  if (entry === true) fee = 0;
  else if (entry && typeof entry === "object" && Number(entry.lateFee) > 0) fee = Number(entry.lateFee);
  else fee = applicableLateFee(state, month, _today);
  return base + fee;
}

export function totalDueAmount(state, month = state?.currentMonth) {
  if (!state || !Array.isArray(state.members)) return 0;
  return state.members.reduce((sum, m) => sum + memberDueAmount(state, m, month), 0);
}

export function normalizeAuction(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (!Number.isInteger(value.month) || value.month < 1) return null;
  const bids = (Array.isArray(value.bids) ? value.bids : [])
    .filter((b) => b && typeof b.memberId === "string" && Number.isFinite(Number(b.amount)) && Number(b.amount) > 0)
    .map((b) => ({ memberId: b.memberId, amount: Number(b.amount), at: typeof b.at === "string" ? b.at : new Date(0).toISOString() }));
  return {
    month: value.month,
    bids,
    winnerId: typeof value.winnerId === "string" && value.winnerId ? value.winnerId : null,
  };
}

export function auctionForCurrent(state) {
  const auction = normalizeAuction(state?.auction);
  if (!auction || auction.month !== state.currentMonth) return null;
  return auction;
}

export function auctionWinnerMember(state) {
  const auction = auctionForCurrent(state);
  if (!auction || !auction.winnerId) return null;
  return (state.members || []).find((m) => m.id === auction.winnerId) || null;
}

export function auctionDiscount(state) {
  const auction = auctionForCurrent(state);
  const winner = auctionWinnerMember(state);
  if (!auction || !winner) return 0;
  const amounts = auction.bids.filter((b) => b.memberId === winner.id).map((b) => b.amount);
  return amounts.length ? Math.max(...amounts) : 0;
}

export function totalBaseDueAmount(state) {
  if (!state || !Array.isArray(state.members)) return 0;
  return state.members.reduce((sum, m) => sum + memberBaseDue(state, m), 0);
}

export function payoutAmount(state, memberOrId, applyAuctionDiscount = false) {
  if (!state || !Array.isArray(state.members)) return 0;
  const member = memberOrId !== undefined && memberOrId !== null
    ? resolveMember(state, memberOrId)
    : (auctionWinnerMember(state) || state.members[state.currentMonth - 1] || null);
  // Pot = sum of member dues (monthlyAmount * share for each member),
  // e.g. 1000 x 3 with one half share = 2500, not monthlyAmount * count.
  const base = totalBaseDueAmount(state);
  const winner = auctionWinnerMember(state);
  const noMemberArg = memberOrId === undefined || memberOrId === null;
  if (winner && member && member.id === winner.id && (noMemberArg || applyAuctionDiscount)) {
    return Math.max(0, base - auctionDiscount(state));
  }
  return base;
}

// Entry to store for a given accumulated total: legacy true when the fee
// is zero and the ledger is EGP (old ledgers unchanged), {amount, lateFee}
// when full with fee. Foreign-currency ledgers always store an object so
// the rate snapshot has somewhere to live.
function entryForTotal(state, member, month, total) {
  const base = memberBaseDue(state, member);
  const fee = applicableLateFee(state, month);
  const due = base + fee;
  const snapshot = currencySnapshot(state);
  const hasSnapshot = Object.keys(snapshot).length > 0;
  if (total >= due && due > 0) {
    if (fee > 0) return { amount: due, lateFee: fee, ...snapshot };
    return hasSnapshot ? { amount: due, ...snapshot } : true;
  }
  return { amount: total, ...snapshot };
}

export function memberPaidAmount(state, memberId, month = state.currentMonth) {
  const member = resolveMember(state, memberId);
  const base = memberBaseDue(state, member);
  const entry = state.payments?.[month]?.[memberId];
  if (entry === true) return base;
  if (entry && typeof entry === "object") {
    const amount = Number(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const fee = Number(entry.lateFee) > 0 ? Number(entry.lateFee) : applicableLateFee(state, month);
    return Math.min(amount, base + fee);
  }
  return 0;
}

// A member counts as paid only when the full instalment (share due plus
// any current late fee) is covered. Legacy true always counts as paid.
export function isFullPaid(state, memberId, month = state.currentMonth) {
  const entry = state.payments?.[month]?.[memberId];
  if (entry === true) return true;
  const due = memberDueAmount(state, memberId, month);
  return due > 0 && memberPaidAmount(state, memberId, month) >= due;
}

// Backward-compatible alias kept for internal/external callers.
export function isPartialPaid(state, memberId, month = state.currentMonth) {
  const amount = memberPaidAmount(state, memberId, month);
  return amount > 0 && !isFullPaid(state, memberId, month);
}

// --- Stage 28: completion certificate eligibility ---------------------------
// The ledger is finished once its last month is fully settled by everyone
// (there is no stored finished flag; advanceMonth stops at the last month).
export function isLedgerFinished(state) {
  if (!state || !Array.isArray(state.members) || state.members.length === 0) return false;
  if (state.currentMonth > state.members.length) return true;
  if (state.currentMonth !== state.members.length) return false;
  return state.members.every((m) => isFullPaid(state, m.id, state.currentMonth));
}

export function memberReceived(state, memberId) {
  if (!state || !Array.isArray(state.members)) return false;
  const index = state.members.findIndex((m) => m.id === memberId);
  if (index === -1) return false;
  return index + 1 < state.currentMonth;
}

export function memberCompletedAllMonths(state, memberId) {
  if (!state || !Array.isArray(state.members) || state.members.length === 0) return false;
  if (!state.members.some((m) => m.id === memberId)) return false;
  for (let m = 1; m <= state.members.length; m += 1) {
    if (!isFullPaid(state, memberId, m)) return false;
  }
  return true;
}

export function memberMonthsCompleted(state, memberId) {
  if (!state || !Array.isArray(state.members)) return 0;
  let count = 0;
  for (let m = 1; m <= state.members.length; m += 1) {
    if (isFullPaid(state, memberId, m)) count += 1;
  }
  return count;
}

export function memberTotalPaidAmount(state, memberId) {
  if (!state || !Array.isArray(state.members)) return 0;
  let total = 0;
  for (let m = 1; m <= state.members.length; m += 1) {
    total += memberPaidAmount(state, memberId, m);
  }
  return total;
}

// A certificate is shown when the ledger finished or the member already
// received their turn; the owner may also issue one for any member who
// completed all months, even before then.
export function certificateEligible(state, memberId, isOwner = false) {
  if (!state || !Array.isArray(state.members)) return false;
  if (!state.members.some((m) => m.id === memberId)) return false;
  if (isLedgerFinished(state)) return true;
  if (memberReceived(state, memberId)) return true;
  if (isOwner && memberCompletedAllMonths(state, memberId)) return true;
  return false;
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
const AUTO_BACKUP_LIMIT_BYTES = 800 * 1024;
function autoBackupKey(ledgerId) {
  return `gameya-auto-backups-${normalizeLedgerId(ledgerId)}`;
}
function autoBackupSkippedKey(ledgerId) {
  return `gameya-auto-backup-skipped-${normalizeLedgerId(ledgerId)}`;
}
export function listAutoBackups(ledgerId = DEFAULT_LEDGER_ID) {
  try {
    const raw = localStorage.getItem(autoBackupKey(ledgerId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b) => b && b.ledger && typeof b.ledger === "object");
  } catch {
    return [];
  }
}
export function autoBackupSkippedAt(ledgerId = DEFAULT_LEDGER_ID) {
  try {
    return localStorage.getItem(autoBackupSkippedKey(ledgerId)) || "";
  } catch {
    return "";
  }
}
// Owner mutation snapshot: keep the last 3 rotating snapshots locally.
// Snapshots over 800KB are skipped (and noted for the settings list).
export function saveAutoBackup(state, ledgerId = DEFAULT_LEDGER_ID) {
  if (!state || typeof state !== "object") return false;
  try {
    const backup = exportBackup(state, ledgerId);
    const at = new Date().toISOString();
    const item = { at, size: 0, exportedAt: backup.exportedAt, ledgerId: backup.ledgerId, ledger: backup.ledger };
    const raw = JSON.stringify(item);
    const bytes = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(raw).length : raw.length;
    item.size = bytes;
    if (bytes > AUTO_BACKUP_LIMIT_BYTES) {
      try { localStorage.setItem(autoBackupSkippedKey(ledgerId), at); } catch { /* ignore */ }
      return false;
    }
    const next = [item, ...listAutoBackups(ledgerId)].slice(0, 3);
    localStorage.setItem(autoBackupKey(ledgerId), JSON.stringify(next));
    try { localStorage.removeItem(autoBackupSkippedKey(ledgerId)); } catch { /* ignore */ }
    return true;
  } catch {
    return false;
  }
}

async function mutateLedger(mutator, ledgerId = DEFAULT_LEDGER_ID, { allowCreate = false } = {}) {
  const id = normalizeLedgerId(ledgerId);
  const ref = ledgerRefFor(id);
  let snapshotCandidate = null;
  await runTransaction(db, async (tx) => {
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
    snapshotCandidate = { ...state, ...updates, lastUpdated: Date.now() };
    if (exists) {
      tx.update(ref, { ...updates, lastUpdated: Date.now() });
    } else {
      tx.set(ref, { ...state, ...updates, lastUpdated: Date.now() });
    }
  });
  // Stage 24 auto-backup: only the ledger owner's own mutations snapshot.
  if (snapshotCandidate && snapshotCandidate.ownerUid && auth.currentUser && auth.currentUser.uid === snapshotCandidate.ownerUid) {
    saveAutoBackup(snapshotCandidate, id);
  }
}

export async function markPaid(memberId, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
    const month = state.currentMonth;
    const member = state.members.find((m) => m.id === memberId);
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    state.payments[month][memberId] = entryForTotal(state, member, month, memberDueAmount(state, member, month));

    // Once paid, the old unpaid note no longer applies.
    if (member) {
      delete member.statusNote;
      delete member.statusTone;
    }

    return {
      members: state.members,
      payments: state.payments,
      log: withLog(state, logEntry("pay", { memberId, month, amount: memberDueAmount(state, member, month), ...currencySnapshot(state) })),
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
    const due = memberDueAmount(state, member, month);
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    const already = memberPaidAmount(state, memberId, month);
    let added = Math.min(entered, due - already);
    if (added <= 0) return null;
    const total = already + added;
    const full = total >= due;
    state.payments[month][memberId] = entryForTotal(state, member, month, total);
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
        logEntry(full ? "pay" : "partial", { memberId, month, amount: added, ...currencySnapshot(state) }),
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
  lateFee,
  autoAdvance,
  currencyMode,
  currencyRate,
  currencyRateUpdatedAt,
  season,
  seasonDeferDays,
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
  // Stage 27: currency fields are preserved unless explicitly passed.
  // Foreign modes need a manually entered rate + date (never fetched).
  const currencyTouched =
    currencyMode !== undefined || currencyRate !== undefined || currencyRateUpdatedAt !== undefined;
  let cleanCurrency = null;
  if (currencyTouched) {
    const mode = normalizeCurrencyMode(currencyMode);
    if (currencyMode !== undefined && !CURRENCY_MODES.includes(currencyMode)) {
      throw new Error("عملة الدفتر غير صالحة");
    }
    if (mode === "EGP") {
      cleanCurrency = { mode, rate: null, rateUpdatedAt: null };
    } else {
      const rate = Number(currencyRate);
      const rateDate = validRateDate(currencyRateUpdatedAt);
      if (!Number.isFinite(rate) || rate <= 0 || !rateDate) {
        throw new Error("اكتب سعر الصرف وتاريخه");
      }
      cleanCurrency = { mode, rate, rateUpdatedAt: rateDate };
    }
  }
  // Stage 28: Ramadan/Eid season — owner-only, validated, and audited when
  // it toggles. Undefined preserves what the ledger already stores.
  let cleanSeason = null;
  if (season !== undefined || seasonDeferDays !== undefined) {
    const rawMode = season === undefined ? undefined : season;
    if (rawMode !== undefined && !SEASON_MODES.includes(rawMode)) {
      throw new Error("وضع الموسم غير صالح");
    }
    if (seasonDeferDays !== undefined) {
      const days = Number(seasonDeferDays);
      if (!Number.isInteger(days) || days < 0 || days > 30) {
        throw new Error("أيام التأجيل غير صالحة");
      }
    }
    const candidate = normalizeSeasonConfig({
      season: rawMode,
      seasonDeferDays,
    });
    cleanSeason = { mode: candidate.mode, deferDays: candidate.deferDays };
  }
  await mutateLedger((state) => {
    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > state.members.length
    ) {
      throw new Error("رقم الشهر غير صالح");
    }
    const nextCurrency = cleanCurrency || normalizeCurrencyConfig(state);
    const prevCurrency = normalizeCurrencyConfig(state);
    const currencyChanged =
      nextCurrency.mode !== prevCurrency.mode ||
      nextCurrency.rate !== prevCurrency.rate ||
      nextCurrency.rateUpdatedAt !== prevCurrency.rateUpdatedAt;
    
    // Season changes are audited (if not missing).
    const prevSeason = normalizeSeasonConfig(state);
    // Partial update (only deferDays passed) keeps the stored mode.
    const nextSeason = cleanSeason
      ? season === undefined
        ? { mode: prevSeason.mode, deferDays: prevSeason.mode === "none" ? 0 : Number(seasonDeferDays) }
        : cleanSeason
      : prevSeason;
    const seasonChanged =
      cleanSeason &&
      (nextSeason.mode !== prevSeason.mode ||
        nextSeason.deferDays !== prevSeason.deferDays);

    let nextLog = withLog(state, logEntry("settings", { month }));
    if (currencyChanged) {
      const currencyLog = validLogEntries(nextLog);
      currencyLog.push(
        logEntry("currency-rate", {
          month,
          currencyMode: nextCurrency.mode,
          rate: nextCurrency.rate,
          rateUpdatedAt: nextCurrency.rateUpdatedAt,
          previousMode: prevCurrency.mode,
          previousRate: prevCurrency.rate,
        }),
      );
      nextLog = currencyLog.slice(-200);
    }
    if (seasonChanged) {
      const seasonLog = validLogEntries(nextLog);
      seasonLog.push(
        logEntry("season-settings", {
          month,
          season: nextSeason.mode,
          deferDays: nextSeason.deferDays,
          previousSeason: prevSeason.mode,
          previousDeferDays: prevSeason.deferDays,
        }),
      );
      nextLog = seasonLog.slice(-200);
    }
    return {
      name: cleanName,
      monthlyAmount: amount,
      currentMonth: month,
      currentMonthLabel,
      dueMode: cleanDueMode,
      dueDay: cleanDueDay,
      dueDate: cleanDueDate,
      // Stage 24: preserved unless the caller explicitly passes them.
      lateFee: lateFee === undefined ? normalizeLateFee(state.lateFee) : normalizeLateFee(lateFee),
      autoAdvance: autoAdvance === undefined ? state.autoAdvance === true : autoAdvance === true,
      // Stage 27: preserved unless passed; a rate/mode change is audited.
      currencyMode: nextCurrency.mode,
      currencyRate: nextCurrency.rate,
      currencyRateUpdatedAt: nextCurrency.rateUpdatedAt,
      // Stage 28: preserved unless passed; season change is audited.
      season: nextSeason.mode,
      seasonDeferDays: nextSeason.deferDays,
      log: nextLog,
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

// Stage 24: owner-only in the UI; share is 1 (full) or 0.5 (half).
export async function updateMemberShare(id, share, ledgerId = DEFAULT_LEDGER_ID) {
  const clean = Number(share) === 0.5 ? 0.5 : 1;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    if (memberShare(member) === clean) return null;
    if (clean === 1) delete member.share;
    else member.share = 0.5;
    return { members: state.members, log: withLog(state, logEntry("share", { memberId: id, share: clean })) };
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
      state.payments[month][id] = entryForTotal(state, member, month, memberDueAmount(state, member, month));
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
          ...(paid ? { amount: memberDueAmount(state, member, month), ...currencySnapshot(state) } : {}),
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
      state.payments[month][memberId] = entryForTotal(state, member, month, memberDueAmount(state, member, month));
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
          ...(paid ? { amount: memberDueAmount(state, member, month), ...currencySnapshot(state) } : {}),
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
    // Stage 26 honour: the completed month's top member is stored once.
    const honours = normalizeHonours(state.honours);
    const completed = state.currentMonth;
    if (!honours.some((h) => h.month === completed)) {
      const top = topMemberForMonth(state, completed);
      if (top) honours.push({ month: completed, memberId: top.member.id });
    }
    return {
      currentMonth: nextMonth,
      currentMonthLabel: nextLabel,
      honours,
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
      honours: [],
      payoutSplits: [],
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
  return isFullPaid(state, memberId, month);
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
      lateFee: normalizeLateFee(state.lateFee),
      autoAdvance: state.autoAdvance === true,
      auction: normalizeAuction(state.auction),
      drawLog: normalizeDrawLog(state.drawLog),
      emergency: normalizeEmergency(state.emergency),
      honours: normalizeHonours(state.honours),
      payoutSplits: normalizePayoutSplits(state.payoutSplits),
      currencyMode: normalizeCurrencyConfig(state).mode,
      currencyRate: normalizeCurrencyConfig(state).rate,
      currencyRateUpdatedAt: normalizeCurrencyConfig(state).rateUpdatedAt,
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
    if (Number(clean.share) === 0.5) clean.share = 0.5;
    else delete clean.share;
    const guarantor = normalizeGuarantor(clean);
    if (guarantor && isValidPhoneInput(guarantor.phone)) clean.guarantor = guarantor;
    else delete clean.guarantor;
    return clean;
  });
  const restoredAuction = normalizeAuction(ledgerData.auction);
  if (restoredAuction) {
    restoredAuction.bids = restoredAuction.bids.filter((b) => members.some((m) => m.id === b.memberId));
    if (restoredAuction.winnerId && !members.some((m) => m.id === restoredAuction.winnerId)) restoredAuction.winnerId = null;
  }
  // Keep the backup's log only when it is an array of objects; anything
  // else (or a missing log) becomes []. The restore itself is then logged.
  const restoredLog = validLogEntries(ledgerData.log);
  restoredLog.push(logEntry("restore", { month: ledgerData.currentMonth }));
  // Stage 27: a foreign-mode backup rests only with a usable rate+date;
  // anything else falls back to plain EGP (old backups stay valid).
  const restoredCurrencyRaw = normalizeCurrencyConfig(ledgerData);
  const restoredCurrency =
    restoredCurrencyRaw.mode !== "EGP" && (!restoredCurrencyRaw.rate || !restoredCurrencyRaw.rateUpdatedAt)
      ? { mode: "EGP", rate: null, rateUpdatedAt: null }
      : restoredCurrencyRaw;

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
      lateFee: normalizeLateFee(ledgerData.lateFee),
      autoAdvance: ledgerData.autoAdvance === true,
      auction: restoredAuction,
      drawLog: normalizeDrawLog(ledgerData.drawLog),
      emergency: normalizeEmergency(ledgerData.emergency),
      honours: normalizeHonours(ledgerData.honours).filter((h) => members.some((m) => m.id === h.memberId)),
      payoutSplits: normalizePayoutSplits(ledgerData.payoutSplits).filter((s) => members.some((m) => m.id === s.memberId)),
      currencyMode: restoredCurrency.mode,
      currencyRate: restoredCurrency.rate,
      currencyRateUpdatedAt: restoredCurrency.rateUpdatedAt,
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
    drawLog: [],
    emergency: { enabled: false, monthlyPerMember: 0, balance: 0, entries: [] },
    honours: [],
    payoutSplits: [],
    currencyMode: "EGP",
    currencyRate: null,
    currencyRateUpdatedAt: null,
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
    const due = memberDueAmount(state, member, month);
    if (!state.payments) state.payments = {};
    if (!state.payments[month]) state.payments[month] = {};
    const already = memberPaidAmount(state, memberId, month);
    const added = Math.max(0, Math.min(entered, due - already));
    const total = already + added;
    const full = due > 0 && total >= due;
    state.payments[month][memberId] = entryForTotal(state, member, month, total);
    if (full) {
      delete member.statusNote;
      delete member.statusTone;
    }
    tx.update(ledgerRef, {
      members: state.members,
      payments: state.payments,
      log: withLog(state, logEntry("claim-approve", { memberId, month, amount: added, ...currencySnapshot(state) })),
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

// --- Stage 24 auction (current month only) --------------------------------
export async function addAuctionBid(memberId, amount, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanAmount = Number(amount);
  if (!memberId || !Number.isFinite(cleanAmount) || cleanAmount <= 0) throw new Error("المبلغ غير صالح");
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === memberId);
    if (!member) throw new Error("العضو مش موجود");
    let auction = auctionForCurrent(state);
    if (!auction) auction = { month: state.currentMonth, bids: [], winnerId: null };
    auction.bids.push({ memberId, amount: cleanAmount, at: new Date().toISOString() });
    // Approving a fresh winner later re-derives the discount; a new bid
    // after a win does not silently change the approved winner.
    return {
      auction,
      log: withLog(state, logEntry("auction-bid", { memberId, month: state.currentMonth, amount: cleanAmount })),
    };
  }, ledgerId);
  return true;
}

export async function approveAuctionWinner(memberId, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
    const auction = auctionForCurrent(state);
    if (!auction || !auction.bids.length) throw new Error("مفيش مزايدات");
    const candidates = memberId ? auction.bids.filter((b) => b.memberId === memberId) : auction.bids;
    if (!candidates.length) throw new Error("العضو مش موجود");
    const best = [...candidates].sort((a, b) => b.amount - a.amount)[0];
    auction.winnerId = best.memberId;
    return {
      auction,
      log: withLog(state, logEntry("auction-win", { memberId: best.memberId, month: state.currentMonth, amount: best.amount })),
    };
  }, ledgerId);
  return true;
}

export async function clearAuction(ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
    const auction = auctionForCurrent(state);
    if (!auction) return null;
    return {
      auction: { month: state.currentMonth, bids: [], winnerId: null },
      log: withLog(state, logEntry("auction-clear", { month: state.currentMonth })),
    };
  }, ledgerId);
  return true;
}

// --- Stage 26: fair draw, emergency fund, honours, payout splits, guarantor ---

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  window.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeDrawLog(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((d) => d && typeof d === "object" && typeof d.seed === "string" && d.seed && Array.isArray(d.order))
    .map((d) => ({
      seed: d.seed,
      at: typeof d.at === "string" && d.at ? d.at : new Date(0).toISOString(),
      currentMonth: Number.isInteger(d.currentMonth) ? d.currentMonth : 0,
      order: d.order.filter((id) => typeof id === "string"),
    }));
}

export function lastDraw(state) {
  const log = normalizeDrawLog(state?.drawLog);
  return log.length ? log[log.length - 1] : null;
}

// Fisher-Yates over ONLY the future positions (> currentMonth) using
// crypto randomness; current and past receivers never move. Returns a
// proposal {seed, order} that the UI shows before applying.
export function generateDrawProposal(state) {
  if (!state || !Array.isArray(state.members)) return null;
  const ids = state.members.map((m) => m.id);
  const future = ids.slice(state.currentMonth);
  if (future.length < 2) return null;
  const seed = randomHex(16);
  const shuffled = [...future];
  const rand = new Uint32Array(1);
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    window.crypto.getRandomValues(rand);
    const j = rand[0] % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return { seed, order: [...ids.slice(0, state.currentMonth), ...shuffled] };
}

export async function applyDraw(orderIds, seed, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanSeed = typeof seed === "string" ? seed.trim() : "";
  if (!cleanSeed || !Array.isArray(orderIds)) return false;
  let applied = false;
  await mutateLedger((state) => {
    const ids = state.members.map((m) => m.id);
    const futureCount = ids.length - state.currentMonth;
    if (futureCount < 2) throw new Error("مفيش أدوار جاية تتغير");
    if (orderIds.length !== ids.length) throw new Error("القرعة غير صالحة");
    const prefix = ids.slice(0, state.currentMonth);
    if (!orderIds.slice(0, state.currentMonth).every((id, i) => id === prefix[i])) throw new Error("القرعة غير صالحة");
    const futureSet = new Set(ids.slice(state.currentMonth));
    const proposedFuture = orderIds.slice(state.currentMonth);
    if (proposedFuture.length !== futureSet.size || !proposedFuture.every((id) => futureSet.has(id))) throw new Error("القرعة غير صالحة");
    const byId = new Map(state.members.map((m) => [m.id, m]));
    state.members = orderIds.map((id) => byId.get(id));
    const drawLog = normalizeDrawLog(state.drawLog);
    drawLog.push({ seed: cleanSeed, at: new Date().toISOString(), currentMonth: state.currentMonth, order: [...orderIds] });
    applied = true;
    return {
      members: state.members,
      drawLog: drawLog.slice(-20),
      log: withLog(state, logEntry("draw", { seed: cleanSeed, month: state.currentMonth })),
    };
  }, ledgerId);
  return applied;
}

export function normalizeEmergency(value) {
  const base = { enabled: false, monthlyPerMember: 0, balance: 0, entries: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const perMember = Number(value.monthlyPerMember);
  const entries = (Array.isArray(value.entries) ? value.entries : [])
    .filter((e) => e && typeof e === "object" && typeof e.memberId === "string" && (e.type === "in" || e.type === "out") && Number.isFinite(Number(e.amount)) && Number(e.amount) > 0)
    .map((e) => ({
      id: typeof e.id === "string" && e.id ? e.id : `${e.at || ""}-${e.memberId}`,
      memberId: e.memberId,
      amount: Number(e.amount),
      type: e.type,
      note: typeof e.note === "string" ? e.note.slice(0, 200) : "",
      at: typeof e.at === "string" && e.at ? e.at : new Date(0).toISOString(),
    }));
  const computed = entries.reduce((sum, e) => sum + (e.type === "in" ? e.amount : -e.amount), 0);
  const stored = Number(value.balance);
  return {
    enabled: value.enabled === true,
    monthlyPerMember: Number.isFinite(perMember) && perMember > 0 ? perMember : 0,
    // Entries are the truth when present; the stored balance is only a
    // fallback for a fund seeded without entries.
    balance: entries.length ? computed : (Number.isFinite(stored) && stored > 0 ? stored : 0),
    entries,
  };
}

export function emergencyFund(state) {
  return normalizeEmergency(state?.emergency);
}

export function emergencyCollectedThisMonth(state, today = new Date()) {
  return emergencyFund(state).entries
    .filter((e) => e.type === "in" && e.at.slice(0, 7) === today.toISOString().slice(0, 7))
    .reduce((sum, e) => sum + e.amount, 0);
}

export async function setEmergencySettings(enabled, monthlyPerMember, ledgerId = DEFAULT_LEDGER_ID) {
  const perMember = Number(monthlyPerMember);
  if (enabled && (!Number.isFinite(perMember) || perMember < 0)) return false;
  await mutateLedger((state) => {
    const current = normalizeEmergency(state.emergency);
    const emergency = {
      ...current,
      enabled: enabled === true,
      monthlyPerMember: Number.isFinite(perMember) && perMember > 0 ? perMember : 0,
    };
    return {
      emergency,
      log: withLog(state, logEntry("emergency-settings", {})),
    };
  }, ledgerId);
  return true;
}

export async function addEmergencyEntry({ memberId, amount, type, note } = {}, ledgerId = DEFAULT_LEDGER_ID) {
  const cleanAmount = Number(amount);
  const cleanType = type === "out" ? "out" : "in";
  if (!memberId || !Number.isFinite(cleanAmount) || cleanAmount <= 0) return false;
  let added = false;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === memberId);
    if (!member) throw new Error("العضو مش موجود");
    const current = normalizeEmergency(state.emergency);
    if (!current.enabled) throw new Error("صندوق الطوارئ مش مفعّل");
    if (cleanType === "out" && cleanAmount > current.balance) return null;
    const entry = {
      id: `${Date.now()}-${randomHex(4)}`,
      memberId,
      amount: cleanAmount,
      type: cleanType,
      note: typeof note === "string" ? note.trim().slice(0, 200) : "",
      at: new Date().toISOString(),
    };
    const entries = [...current.entries, entry];
    const balance = entries.reduce((sum, e) => sum + (e.type === "in" ? e.amount : -e.amount), 0);
    added = true;
    return {
      emergency: { ...current, entries, balance },
      log: withLog(state, logEntry(cleanType === "in" ? "emergency-in" : "emergency-out", { memberId, amount: cleanAmount })),
    };
  }, ledgerId);
  return added;
}

export function normalizeHonours(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((h) => h && typeof h === "object" && Number.isInteger(h.month) && h.month >= 1 && typeof h.memberId === "string" && h.memberId)
    .map((h) => ({ month: h.month, memberId: h.memberId }));
}

export function honoursForMember(state, memberId) {
  return normalizeHonours(state?.honours).filter((h) => h.memberId === memberId);
}

function countedRatioForMonth(state, memberId, month) {
  if (isFullPaid(state, memberId, month)) return 1;
  const due = memberDueAmount(state, memberId, month);
  if (!(due > 0)) return 0;
  return Math.min(1, Math.max(0, memberPaidAmount(state, memberId, month) / due));
}

function reliabilityAtMonth(state, memberId, month) {
  const currentRatio = countedRatioForMonth(state, memberId, month);
  let score;
  if (month > 1) {
    let paid = 0;
    let due = 0;
    for (let m = 1; m < month; m += 1) {
      const monthDue = memberDueAmount(state, memberId, m);
      due += monthDue;
      paid += countedRatioForMonth(state, memberId, m) * monthDue;
    }
    score = Math.round(100 * (0.7 * (due > 0 ? paid / due : 0) + 0.3 * currentRatio));
  } else if (currentRatio >= 1) score = 100;
  else if (currentRatio > 0) score = Math.round(60 + 40 * currentRatio);
  else score = 60;
  return Math.min(100, Math.max(0, score));
}

function streakEndingAt(state, memberId, month) {
  let streak = 0;
  for (let m = month; m >= 1; m -= 1) {
    if (!isFullPaid(state, memberId, m)) break;
    streak += 1;
  }
  return streak;
}

// Top member for a month by reliability, then streak, then this month's
// paid ratio; earliest turn breaks remaining ties deterministically.
export function topMemberForMonth(state, month = state?.currentMonth) {
  if (!state || !Array.isArray(state.members) || !Number.isInteger(month) || month < 1) return null;
  let best = null;
  for (const member of state.members) {
    const candidate = {
      member,
      score: reliabilityAtMonth(state, member.id, month),
      streak: streakEndingAt(state, member.id, month),
      ratio: countedRatioForMonth(state, member.id, month),
    };
    if (!best
      || candidate.score > best.score
      || (candidate.score === best.score && candidate.streak > best.streak)
      || (candidate.score === best.score && candidate.streak === best.streak && candidate.ratio > best.ratio)) {
      best = candidate;
    }
  }
  return best;
}

export function normalizePayoutSplits(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s) => s && typeof s === "object" && Number.isInteger(s.month) && s.month >= 1 && typeof s.memberId === "string" && s.memberId && Array.isArray(s.parts))
    .map((s) => ({
      month: s.month,
      memberId: s.memberId,
      parts: s.parts
        .filter((p) => p && typeof p === "object" && Number.isFinite(Number(p.amount)) && Number(p.amount) > 0 && typeof p.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate))
        .map((p) => {
          const part = { amount: Number(p.amount), dueDate: p.dueDate };
          if (typeof p.paidAt === "string" && p.paidAt) part.paidAt = p.paidAt;
          return part;
        }),
    }))
    .filter((s) => s.parts.length >= 2 && s.parts.length <= 4);
}

export function payoutSplitFor(state, month, memberId) {
  return normalizePayoutSplits(state?.payoutSplits).find((s) => s.month === month && s.memberId === memberId) || null;
}

function effectiveReceiver(state) {
  return auctionWinnerMember(state) || state.members[state.currentMonth - 1] || null;
}

export async function setPayoutSplit(month, memberId, parts, ledgerId = DEFAULT_LEDGER_ID) {
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 4) return false;
  let saved = false;
  await mutateLedger((state) => {
    if (month !== state.currentMonth) throw new Error("التقسيم للشهر الحالي بس");
    const receiver = effectiveReceiver(state);
    if (!receiver || receiver.id !== memberId) throw new Error("المستلم مش موجود");
    const total = payoutAmount(state, memberId, true);
    const cleanParts = parts.map((p) => ({ amount: Number(p.amount), dueDate: typeof p.dueDate === "string" ? p.dueDate : "" }));
    if (cleanParts.some((p) => !Number.isFinite(p.amount) || p.amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(p.dueDate))) throw new Error("أجزاء التقسيم غير صالحة");
    if (cleanParts.reduce((sum, p) => sum + p.amount, 0) !== total) throw new Error("مجموع الأجزاء لازم يساوي مبلغ القبضة");
    const existing = payoutSplitFor(state, month, memberId);
    const merged = cleanParts.map((p, i) => {
      const prev = existing?.parts[i];
      return prev && prev.paidAt ? { ...p, paidAt: prev.paidAt } : p;
    });
    const rest = normalizePayoutSplits(state.payoutSplits).filter((s) => !(s.month === month && s.memberId === memberId));
    saved = true;
    return {
      payoutSplits: [...rest, { month, memberId, parts: merged }],
      log: withLog(state, logEntry("payout-split", { memberId, month, amount: total })),
    };
  }, ledgerId);
  return saved;
}

export async function markPayoutPartPaid(month, memberId, partIndex, paid, ledgerId = DEFAULT_LEDGER_ID) {
  await mutateLedger((state) => {
    const splits = normalizePayoutSplits(state.payoutSplits);
    const split = splits.find((s) => s.month === month && s.memberId === memberId);
    if (!split || !Number.isInteger(partIndex) || partIndex < 0 || partIndex >= split.parts.length) return null;
    const parts = split.parts.map((p, i) => {
      if (i !== partIndex) return p;
      const next = { amount: p.amount, dueDate: p.dueDate };
      if (paid) next.paidAt = new Date().toISOString();
      return next;
    });
    return {
      payoutSplits: splits.map((s) => (s === split ? { ...s, parts } : s)),
      log: withLog(state, logEntry(paid ? "payout-part-paid" : "payout-part-undo", { memberId, month, amount: parts[partIndex].amount })),
    };
  }, ledgerId);
  return true;
}

export function normalizeGuarantor(member) {
  const g = member?.guarantor;
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  const name = typeof g.name === "string" ? g.name.trim().slice(0, 80) : "";
  const phone = typeof g.phone === "string" ? g.phone.trim().slice(0, 32) : "";
  if (!name && !phone) return null;
  return { name, phone };
}

export async function updateMemberGuarantor(id, guarantor, ledgerId = DEFAULT_LEDGER_ID) {
  const name = typeof guarantor?.name === "string" ? guarantor.name.trim().slice(0, 80) : "";
  const phone = typeof guarantor?.phone === "string" ? guarantor.phone.trim() : "";
  if (!isValidPhoneInput(phone)) return false;
  await mutateLedger((state) => {
    const member = state.members.find((m) => m.id === id);
    if (!member) throw new Error("العضو مش موجود");
    if (name || phone) member.guarantor = { name, phone };
    else delete member.guarantor;
    return { members: state.members, log: withLog(state, logEntry("guarantor", { memberId: id })) };
  }, ledgerId);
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
