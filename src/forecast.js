// Stage 25 forecast & reliability — pure client-side derivations from the
// existing payments data only. Nothing is stored and no new data is read.
import {
  memberPaidAmount,
  memberDueAmount,
  isFullPaid,
  totalDueAmount,
  computeDueDate,
} from "./data/store";

function clamp01(n) {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
}

// Amount actually counted toward a month's due for ratio maths: full pays
// count 1, partials count the paid share, legacy true is a full pay.
function countedRatio(state, memberId, month) {
  if (isFullPaid(state, memberId, month)) return 1;
  const due = memberDueAmount(state, memberId, month);
  if (!(due > 0)) return 0;
  return clamp01(memberPaidAmount(state, memberId, month) / due);
}

function bandFor(score) {
  if (score >= 85) return "good";
  if (score >= 60) return "sometimes";
  return "risk";
}

// 0-100 reliability: past completed months weighted 70% (paid amounts
// cover full + partial payments) plus current-month status 30%.
// With no completed months there is no history to judge: full current pay
// is 100, a partial scales from a neutral 60, unpaid stays neutral 60
// (bottom of the middle band, so a brand-new month flags nobody).
export function reliabilityForMember(state, memberId) {
  const current = state?.currentMonth || 1;
  const currentRatio = countedRatio(state, memberId, current);
  let score;
  if (current > 1) {
    let paid = 0;
    let due = 0;
    for (let m = 1; m < current; m += 1) {
      const monthDue = memberDueAmount(state, memberId, m);
      due += monthDue;
      paid += countedRatio(state, memberId, m) * monthDue;
    }
    const pastRatio = due > 0 ? paid / due : 0;
    score = Math.round(100 * (0.7 * pastRatio + 0.3 * currentRatio));
  } else if (currentRatio >= 1) {
    score = 100;
  } else if (currentRatio > 0) {
    score = Math.round(60 + 40 * currentRatio);
  } else {
    score = 60;
  }
  const clean = Math.min(100, Math.max(0, score));
  return { score: clean, band: bandFor(clean) };
}

// Consecutive fully-paid months ending at the last completed month.
export function paymentStreak(state, memberId) {
  if (!state) return 0;
  let streak = 0;
  for (let m = state.currentMonth - 1; m >= 1; m -= 1) {
    if (!isFullPaid(state, memberId, m)) break;
    streak += 1;
  }
  return streak;
}

// Final collection ratio across all completed (past) months.
export function historicalRatio(state) {
  const current = state?.currentMonth || 1;
  let paid = 0;
  let due = 0;
  for (let m = 1; m < current; m += 1) {
    const monthDue = totalDueAmount(state, m);
    due += monthDue;
    for (const member of state.members || []) {
      paid += countedRatio(state, member.id, m) * memberDueAmount(state, member.id, m);
    }
  }
  return {
    pastMonths: Math.max(0, current - 1),
    paid,
    due,
    ratio: due > 0 ? clamp01(paid / due) : null,
  };
}

// True only when the ledger actually has a due date (fixed day or a
// specific date). dueMode "none" (or an invalid due setting) has none —
// never invent one.
export function hasDueDate(state, today = new Date()) {
  return computeDueDate(state, today) !== null;
}

// Expected completion for the current month: past final ratio blended
// with the current pace, never below what is already collected.
// Needs a due date and at least 2 past months — otherwise
// available:false (reason "no-due-date" when dueMode is none/invalid).
export function currentMonthForecast(state, today = new Date()) {
  const hist = historicalRatio(state);
  if (!hasDueDate(state, today)) {
    return { available: false, reason: "no-due-date", pastMonths: hist.pastMonths };
  }
  if (hist.pastMonths < 2 || hist.ratio === null) {
    return { available: false, pastMonths: hist.pastMonths };
  }
  const month = state.currentMonth;
  const due = totalDueAmount(state, month);
  const collected = (state.members || []).reduce(
    (sum, m) => sum + memberPaidAmount(state, m.id, month),
    0,
  );
  const currentRatio = due > 0 ? clamp01(collected / due) : 0;
  const blended = clamp01(0.6 * hist.ratio + 0.4 * currentRatio);
  const expectedRatio = Math.max(blended, currentRatio);
  const expectedAmount = due > 0 ? Math.max(collected, Math.round(due * expectedRatio)) : collected;
  return {
    available: true,
    pastMonths: hist.pastMonths,
    due,
    collected,
    expectedAmount,
    pct: due > 0 ? Math.round((expectedAmount / due) * 100) : 0,
  };
}

// Remaining months after the current one: scheduled receiver plus the
// expected collection (that month's due x the historical ratio; with no
// history yet the full due is the honest fallback).
export function futureForecast(state) {
  if (!state || !Array.isArray(state.members)) return [];
  const hist = historicalRatio(state);
  const ratio = hist.ratio === null ? 1 : hist.ratio;
  const rows = [];
  for (let m = state.currentMonth + 1; m <= state.members.length; m += 1) {
    const due = totalDueAmount(state, m);
    rows.push({
      month: m,
      receiver: state.members[m - 1] || null,
      due,
      expectedAmount: Math.round(due * ratio),
    });
  }
  return rows;
}

// Unpaid-this-month members whose reliability band is risk. Tied to the
// due date ("قبل الاستحقاق"), so no due date means no early-risk list.
export function earlyRiskMembers(state, today = new Date()) {
  if (!state || !Array.isArray(state.members)) return [];
  if (!hasDueDate(state, today)) return [];
  return state.members.filter(
    (m) =>
      !isFullPaid(state, m.id, state.currentMonth) &&
      reliabilityForMember(state, m.id).band === "risk",
  );
}

function isAfterDue(state, today = new Date()) {
  const due = computeDueDate(state, today);
  if (!due || Number.isNaN(today.getTime())) return false;
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  return todayMidnight > dueMidnight;
}

// Normally-regular members (streak >= 3) who are unpaid after the due date.
// With no due date set there is no "after the due date", so no anomalies.
export function anomalyMembers(state, today = new Date()) {
  if (!state || !Array.isArray(state.members)) return [];
  if (!hasDueDate(state, today)) return [];
  if (!isAfterDue(state, today)) return [];
  return state.members.filter(
    (m) =>
      !isFullPaid(state, m.id, state.currentMonth) &&
      paymentStreak(state, m.id) >= 3,
  );
}

export function isAnomalyMember(state, memberId, today = new Date()) {
  return anomalyMembers(state, today).some((m) => m.id === memberId);
}
