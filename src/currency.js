// Stage 27: dual-currency display helpers. Amounts are always stored in
// the ledger's base unit; foreign ledgers additionally show the EGP
// equivalent at the owner's stored rate. EGP ledgers format exactly as
// they always have (no suffix, same unit), so old renders are unchanged.
// Payment history uses each entry's rate snapshot, never the live rate.
import { fill } from "./i18n";
import {
  formatMoney,
  memberPaidAmount,
  normalizeCurrencyConfig,
  entryCurrencyConfig,
} from "./data/store";

export function unitForMode(mode, t) {
  if (mode === "USD") return t.currencyUsd;
  if (mode === "GOLD_GRAM") return t.currencyGoldGram;
  return t.currencyUnit;
}

export function longUnitForMode(mode, t) {
  if (mode === "USD") return t.currencyUsdLong;
  if (mode === "GOLD_GRAM") return t.currencyGoldLong;
  return t.currencyUnitLong;
}

export function currencyConfigFor(state) {
  return normalizeCurrencyConfig(state);
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

export function egpEquivalentAmount(amount, cfg) {
  if (!cfg || cfg.mode === "EGP" || !cfg.rate) return null;
  return round2(Number(amount) * cfg.rate);
}

// " ≈ 4,800 ج بسعر 48 بتاريخ 2026-01-01" ("" for EGP / missing rate).
export function egpSuffix(amount, cfg, t) {
  const egp = egpEquivalentAmount(amount, cfg);
  if (egp === null) return "";
  const vars = {
    egp: formatMoney(egp),
    egpUnit: t.currencyUnit,
    rate: formatMoney(cfg.rate),
    date: cfg.rateUpdatedAt || "",
  };
  return fill(cfg.rateUpdatedAt ? t.egpEquivalent : t.egpEquivalentNoDate, vars);
}

function cfgForEntry(state, entry) {
  return entryCurrencyConfig(entry) || normalizeCurrencyConfig(state);
}

// Base amount with its unit, plus the EGP equivalent when foreign.
export function formatDual(amount, state, t, { withUnit = true } = {}) {
  const cfg = normalizeCurrencyConfig(state);
  const base = withUnit ? `${formatMoney(amount)} ${unitForMode(cfg.mode, t)}` : formatMoney(amount);
  return base + egpSuffix(amount, cfg, t);
}

// Same, but a stored payment entry's snapshot rate wins over the live one.
export function formatDualForEntry(amount, entry, state, t, { withUnit = true } = {}) {
  const cfg = cfgForEntry(state, entry);
  const base = withUnit ? `${formatMoney(amount)} ${unitForMode(cfg.mode, t)}` : formatMoney(amount);
  return base + egpSuffix(amount, cfg, t);
}

export function egpSuffixForEntry(amount, entry, state, t) {
  return egpSuffix(amount, cfgForEntry(state, entry), t);
}

// EGP value of one recorded payment, from its snapshot when present.
export function paymentEgpAmount(state, memberId, month) {
  const entry = state?.payments?.[month]?.[memberId];
  const cfg = cfgForEntry(state, entry);
  return egpEquivalentAmount(memberPaidAmount(state, memberId, month), cfg);
}

function uniformSuffix(configs, totalEgp, t) {
  if (totalEgp === null) return "";
  const first = configs[0];
  const uniform =
    first && configs.every((c) => c.mode === first.mode && c.rate === first.rate && c.rateUpdatedAt === first.rateUpdatedAt);
  if (uniform) return egpSuffix(totalEgp / (first.rate || 1), first, t);
  return fill(t.egpEquivalentOnly, { egp: formatMoney(totalEgp), egpUnit: t.currencyUnit });
}

function collectMonth(state, month) {
  let base = 0;
  let egpTotal = 0;
  let hasEgp = false;
  const configs = [];
  for (const member of state.members || []) {
    const amt = memberPaidAmount(state, member.id, month);
    base += amt;
    if (amt > 0) {
      const cfg = cfgForEntry(state, state.payments?.[month]?.[member.id]);
      configs.push(cfg);
      const egp = egpEquivalentAmount(amt, cfg);
      if (egp !== null) {
        egpTotal += egp;
        hasEgp = true;
      }
    }
  }
  return { base, egpTotal: round2(egpTotal), hasEgp, configs };
}

// "500 دولار ≈ ..." for a whole month's collected total: base sum, and
// the EGP sum taken from each payment's own snapshot (history-safe).
export function monthCollectedLabel(state, month, t) {
  const current = normalizeCurrencyConfig(state);
  const { base, egpTotal, hasEgp, configs } = collectMonth(state, month);
  if (current.mode === "EGP") return `${formatMoney(base)} ${t.currencyUnit}`;
  const baseLabel = `${formatMoney(base)} ${unitForMode(current.mode, t)}`;
  return baseLabel + (hasEgp ? uniformSuffix(configs, egpTotal, t) : egpSuffix(base, current, t));
}

// Just the " ≈ ..." tail of monthCollectedLabel ("" for EGP ledgers).
export function monthCollectedSuffix(state, month, t) {
  const current = normalizeCurrencyConfig(state);
  if (current.mode === "EGP") return "";
  const { base, egpTotal, hasEgp, configs } = collectMonth(state, month);
  return hasEgp ? uniformSuffix(configs, egpTotal, t) : egpSuffix(base, current, t);
}

// A member's all-time paid total with snapshot-based EGP equivalent.
export function memberTotalPaidLabel(state, memberId, t, upToMonth = state?.currentMonth) {
  const current = normalizeCurrencyConfig(state);
  let base = 0;
  let egpTotal = 0;
  let hasEgp = false;
  const configs = [];
  for (let m = 1; m <= upToMonth; m += 1) {
    const amt = memberPaidAmount(state, memberId, m);
    base += amt;
    if (amt > 0) {
      const cfg = cfgForEntry(state, state.payments?.[m]?.[memberId]);
      configs.push(cfg);
      const egp = egpEquivalentAmount(amt, cfg);
      if (egp !== null) {
        egpTotal += egp;
        hasEgp = true;
      }
    }
  }
  if (current.mode === "EGP") return `${formatMoney(base)} ${t.currencyUnit}`;
  const baseLabel = `${formatMoney(base)} ${unitForMode(current.mode, t)}`;
  return baseLabel + (hasEgp ? uniformSuffix(configs, round2(egpTotal), t) : egpSuffix(base, current, t));
}
