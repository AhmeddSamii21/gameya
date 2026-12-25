import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import {
  HashRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import QRCode from "qrcode";
import {
  subscribeLedger,
  recordPayment,
  updateMemberPhone,
  isValidPhoneInput,
  addMember,
  updateSettings,
  renameMember,
  moveMember,
  deleteMember,
  setPaid,
  setPaidForMonth,
  advanceMonth,
  resetLedger,
  restoreLedger,
  ARABIC_MONTHS,
  getNextMonthLabel,
  isPaid,
  isPartialPaid,
  memberPaidAmount,
  formatMoney,
  loadCachedLedger,
  subscribeAuth,
  signInManager,
  signOutManager,
  ensureSeeded,
  normalizeLedgerId,
  listMyLedgers,
  claimFamilyLedger,
  createLedger,
  deleteLedger,
  parseLedgerMembersCount,
  MANAGER_EMAIL,
  FREE_LIMIT_ERROR_CODE,
  createUpgradeRequest,
  isPlanActive,
  isPlanExpired,
  isCoManagerEmail,
  normalizeCoManagerEmails,
  subscribePendingPaymentClaims,
  subscribePaymentClaim,
  createPaymentClaim,
  compressReceiptImage,
  approvePaymentClaim,
  rejectPaymentClaim,
  swapMemberTurns,
  setAnnouncement,
  setCoManagerEmails,
  memberShare,
  memberDueAmount,
  totalDueAmount,
  applicableLateFee,
  payoutAmount,
  totalBaseDueAmount,
  auctionForCurrent,
  auctionWinnerMember,
  auctionDiscount,
  updateMemberShare,
  addAuctionBid,
  approveAuctionWinner,
  clearAuction,
  listAutoBackups,
  autoBackupSkippedAt,
  normalizePhone,
  generateDrawProposal,
  applyDraw,
  lastDraw,
  emergencyFund,
  emergencyCollectedThisMonth,
  setEmergencySettings,
  addEmergencyEntry,
  payoutSplitFor,
  setPayoutSplit,
  markPayoutPartPaid,
  normalizeGuarantor,
  updateMemberGuarantor,
  isSeasonActive,
  normalizeSeasonConfig,
} from "./data/store";
import {
  currentMonthForecast,
  futureForecast,
  earlyRiskMembers,
  anomalyMembers,
  hasDueDate,
} from "./forecast";
import {
  hasPin,
  isValidPin,
  setPin,
  clearPin,
  verifyPin,
  pinLockRemainingSeconds,
  isPinUnlockedForSession,
  markPinUnlocked,
} from "./pin";
import { Admin } from "./pages/Admin";
import { Pricing } from "./pages/Pricing";
import {
  STRINGS,
  LANG_STORAGE_KEY,
  readLang,
  fill,
  countWords,
  monthLabelForLang,
} from "./i18n";
import { dueInfo } from "./due";
import { buildReminderText } from "./remind";
import { useTheme } from "./theme";
import { useSavingsGoal, expectedFinishDateFor } from "./useSavingsGoal";
import {
  Header,
  StampCircle,
  LeaderRow,
  MemberRow,
  BottomButton,
  ShareIcon,
  EyeIcon,
  TrashIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  ErrorBanner,
  DemoBanner,
  useCountUp,
  BackupSection,
  PrintSummarySection,
  PdfReportSection,
  StatsCard,
  CollectionChart,
  AuditLogSection,
  MemberProfile,
  PushRemindersCard,
  ReliabilityChip,
  StreakBadge,
  AnomalyChip,
  HonourBoard,
  GuarantorChip,
} from "./components";
import { onForegroundPushMessage } from "./push";
import {
  formatDual,
  formatDualForEntry,
  egpSuffix,
  unitForMode,
  currencyConfigFor,
  monthCollectedSuffix,
} from "./currency";

function rootLink(ledgerId = "family") {
  const base = window.location.origin + window.location.pathname;
  const id = normalizeLedgerId(ledgerId);
  return id === "family" ? base : `${base}#/?l=${id}`;
}

function memberLink(memberId, ledgerId = "family", memberToken = "") {
  const base = window.location.origin + window.location.pathname;
  const id = normalizeLedgerId(ledgerId);
  const token = typeof memberToken === "string" ? memberToken : "";
  // With a token the format is always #/view?m=<id>&l=<ledgerId>&k=<token>.
  // Without one (pre-migration family ledger) the legacy format is kept.
  if (token) return `${base}#/view?m=${memberId}&l=${id}&k=${token}`;
  return id === "family"
    ? `${base}#/view?m=${memberId}`
    : `${base}#/view?l=${id}&m=${memberId}`;
}

// Append ?l=<id> (or &l=<id>) to an internal route. The family ledger
// keeps the old param-free format so existing links stay identical.
function withLedgerParam(path, ledgerId = "family") {
  const id = normalizeLedgerId(ledgerId);
  if (id === "family") return path;
  return path + (path.includes("?") ? "&" : "?") + `l=${id}`;
}

// Current ledger id from the hash query (?l=<id> on any route). Missing
// or invalid means the family ledger, so old links keep working.
function readLedgerIdFromHash() {
  try {
    const hash = window.location.hash;
    const qIndex = hash.indexOf("?");
    if (qIndex === -1) return "family";
    return normalizeLedgerId(new URLSearchParams(hash.slice(qIndex + 1)).get("l"));
  } catch {
    return "family";
  }
}

// React Router navigates with history.pushState, which does NOT fire
// hashchange — so a window hashchange listener alone misses in-app
// ledger switches and the old ledger stays subscribed. This component
// lives inside the HashRouter and syncs the selected ledger from the
// router location on every navigation (layout effect: before paint).
function LedgerIdSync({ onLedgerIdChange }) {
  const location = useLocation();
  useLayoutEffect(() => {
    onLedgerIdChange(
      normalizeLedgerId(new URLSearchParams(location.search).get("l")),
    );
  }, [location.search, onLedgerIdChange]);
  return null;
}

// Share with the native sheet when available, otherwise copy the link
// and confirm with a toast.
async function shareOrCopy(url, toastText, showToast, writeErrorText) {
  if (navigator.share) {
    try {
      await navigator.share({ url });
      showToast(toastText);
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
      // fall through to copying
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast(toastText);
    return;
  } catch {
    // fallback for contexts where the clipboard API is unavailable
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = url;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(ta);
    if (!copied) throw new Error("copy failed");
    showToast(toastText);
  } catch {
    showToast(writeErrorText);
  }
}

const THEME_OPTIONS = [
  { value: "light", labelKey: "themeLight" },
  { value: "dark", labelKey: "themeDark" },
  { value: "system", labelKey: "themeSystem" },
];

function ThemeSettingsSection({ themePreference, onThemePreferenceChange, t }) {
  return (
    <section className="card settings-card">
      <h3 className="settings-section-title">{t.appearanceTitle}</h3>
      <div className="theme-options" role="group" aria-label={t.appearanceTitle}>
        {THEME_OPTIONS.map((option) => {
          const active = themePreference === option.value;
          const label = t[option.labelKey];
          return (
            <button
              key={option.value}
              type="button"
              className={"theme-pill" + (active ? " active" : "")}
              aria-pressed={active}
              aria-label={fill(t.appearanceOptionAria, { option: label })}
              onClick={() => onThemePreferenceChange(option.value)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function LanguageSettingsSection({ lang, onLangChange, t }) {
  const options = [
    { value: "ar", label: t.languageArabic },
    { value: "en", label: t.languageEnglish },
  ];
  return (
    <section className="card settings-card">
      <h3 className="settings-section-title">{t.languageTitle}</h3>
      <div className="theme-options" role="group" aria-label={t.languageTitle}>
        {options.map((option) => {
          const active = lang === option.value;
          return (
            <button
              key={option.value}
              type="button"
              className={"theme-pill" + (active ? " active" : "")}
              aria-pressed={active}
              aria-label={option.label}
              onClick={() => onLangChange(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function OfflineBanner({ online, fromCache, t }) {
  if (online && !fromCache) return null;
  return (
    <div className="offline-banner" role="status">
      {!online ? t.offlineBannerOffline : t.offlineBannerUpdating}
    </div>
  );
}

export { OfflineBanner };

function isStandaloneDisplay() {
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch {
    // fall through to the iOS flag below
  }
  return window.navigator.standalone === true;
}

function isIosSafari() {
  const ua = window.navigator.userAgent || "";
  const iosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  const safari =
    /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return iosDevice && safari;
}

function InstallCard({ visible, ios, onInstall, onDismiss, t }) {
  if (!visible) return null;
  return (
    <section className="card install-card">
      <p className="install-text">{ios ? t.installIosHint : t.installTitle}</p>
      {!ios && (
        <button type="button" className="primary-btn install-btn" onClick={onInstall}>
          {t.installButton}
        </button>
      )}
      <button
        type="button"
        className="install-close-btn"
        aria-label={t.closeAria}
        onClick={onDismiss}
      >
        ×
      </button>
    </section>
  );
}

function AnnouncementBanner({ state, t }) {
  const text = typeof state.announcement === "string" ? state.announcement.trim() : "";
  if (!text) return null;
  return (
    <section className="card announcement-banner" role="status">
      <p className="announcement-title">{t.announcementTitle}</p>
      <p className="announcement-text">{text}</p>
    </section>
  );
}

// ---------- Stage 26: payout split + emergency fund cards ----------

function isoDateAfterDays(days) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function equalSplitParts(count, total) {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({
    amount: i === count - 1 ? total - base * (count - 1) : base,
    dueDate: isoDateAfterDays(30 * (i + 1)),
  }));
}

function PayoutSplitSection({ state, isOwner = false, onSaveSplit, onMarkPartPaid, t }) {
  const receiver = auctionWinnerMember(state) || state.members[state.currentMonth - 1] || null;
  const total = payoutAmount(state, receiver, true);
  const existing = receiver ? payoutSplitFor(state, state.currentMonth, receiver.id) : null;
  const [count, setCount] = useState(existing ? existing.parts.length : 2);
  const [parts, setParts] = useState(() =>
    existing ? existing.parts.map((p) => ({ amount: String(p.amount), dueDate: p.dueDate })) : equalSplitParts(2, total).map((p) => ({ amount: String(p.amount), dueDate: p.dueDate })),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!receiver || (!isOwner && !existing)) return null;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const clean = parts.map((p) => ({ amount: Number(p.amount), dueDate: p.dueDate }));
    if (clean.some((p) => !Number.isFinite(p.amount) || p.amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(p.dueDate))) {
      setError(t.errPaymentAmount);
      return;
    }
    if (clean.reduce((sum, p) => sum + p.amount, 0) !== total) {
      setError(fill(t.payoutSplitSumError, { amount: formatMoney(total), currency: unitForMode(currencyConfigFor(state).mode, t) }));
      return;
    }
    setBusy(true);
    const ok = await onSaveSplit(state.currentMonth, receiver.id, clean);
    setBusy(false);
    if (ok) setError("");
  }

  async function togglePartPaid(index, paid) {
    if (busy) return;
    setBusy(true);
    await onMarkPartPaid(state.currentMonth, receiver.id, index, paid);
    setBusy(false);
  }

  return (
    <section className="card payout-split-card" aria-label={t.payoutSplitTitle}>
      <h2 className="section-title">{t.payoutSplitTitle}</h2>
      <p className="small-muted">{fill(t.payoutSplitReceiver, { name: receiver.name })} · {fill(t.payoutSplitTotal, {})}: {formatDual(total, state, t)}</p>
      {existing && (
        <div className="auction-bids">
          {existing.parts.map((part, i) => (
            <div key={i} className="auction-bid-row payout-part-row">
              <span className="auction-bid-name">{fill(t.payoutSplitPart, { n: i + 1 })}</span>
              <span className="small-muted">{formatDual(part.amount, state, t)} · {part.dueDate}</span>
              <span className={part.paidAt ? "chip chip-paid" : "chip chip-unpaid"}>{part.paidAt ? t.payoutSplitPaid : t.payoutSplitUnpaid}</span>
              {isOwner && (
                <button type="button" className="ghost-btn" disabled={busy} onClick={() => togglePartPaid(i, !part.paidAt)}>
                  {part.paidAt ? t.payoutSplitMarkUnpaid : t.payoutSplitMarkPaid}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {isOwner && (
        <form className="add-form" onSubmit={submit}>
          <div className="settings-field">
            <label htmlFor="split-count">{t.payoutSplitPartsCount}</label>
            <select
              id="split-count"
              className="settings-input"
              value={count}
              disabled={busy}
              onChange={(e) => {
                const n = Number(e.target.value);
                setCount(n);
                setParts(existing && existing.parts.length === n ? existing.parts.map((p) => ({ amount: String(p.amount), dueDate: p.dueDate })) : equalSplitParts(n, total).map((p) => ({ amount: String(p.amount), dueDate: p.dueDate })));
                setError("");
              }}
            >
              {[2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          {parts.map((part, i) => (
            <div key={i} className="settings-field">
              <label htmlFor={`split-amount-${i}`}>{fill(t.payoutSplitPart, { n: i + 1 })} — {t.payoutSplitAmountBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
              <input
                id={`split-amount-${i}`}
                className="settings-input"
                type="number"
                min="1"
                inputMode="numeric"
                value={part.amount}
                disabled={busy}
                onChange={(e) => { const next = [...parts]; next[i] = { ...next[i], amount: e.target.value }; setParts(next); setError(""); }}
              />
              <label htmlFor={`split-date-${i}`}>{t.payoutSplitDueDate}</label>
              <input
                id={`split-date-${i}`}
                className="settings-input"
                type="date"
                value={part.dueDate}
                disabled={busy}
                onChange={(e) => { const next = [...parts]; next[i] = { ...next[i], dueDate: e.target.value }; setParts(next); setError(""); }}
              />
            </div>
          ))}
          {error && <p className="field-error" role="alert">{error}</p>}
          <button type="submit" className="primary-btn" disabled={busy}>{t.payoutSplitSet}</button>
        </form>
      )}
    </section>
  );
}

function EmergencyFundCard({ state, isOwner = false, onAddEntry, t }) {
  const [memberId, setMemberId] = useState(state.members[0]?.id || "");
  const [type, setType] = useState("in");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fund = emergencyFund(state);
  if (!fund.enabled) return null;
  const collected = emergencyCollectedThisMonth(state);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const value = Number(amount);
    if (!memberId || amount.trim() === "" || !Number.isFinite(value) || value <= 0) {
      setError(t.errPaymentAmount);
      return;
    }
    if (type === "out" && value > fund.balance) {
      setError(t.emergencyInsufficient);
      return;
    }
    setBusy(true);
    const ok = await onAddEntry({ memberId, amount: value, type, note });
    setBusy(false);
    if (ok) {
      setAmount("");
      setNote("");
      setError("");
    }
  }

  return (
    <section className="card emergency-card" aria-label={t.emergencyTitle}>
      <h2 className="section-title">{t.emergencyTitle}</h2>
      <LeaderRow label={t.emergencyBalance} value={formatDual(fund.balance, state, t)} />
      <LeaderRow label={t.emergencyCollectedThisMonth} value={formatDual(collected, state, t)} />
      {isOwner && (
        <form className="add-form" onSubmit={submit}>
          <div className="settings-field">
            <label htmlFor="emergency-member">{t.emergencyMember}</label>
            <select id="emergency-member" className="settings-input" value={memberId} disabled={busy} onChange={(e) => setMemberId(e.target.value)}>
              {state.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="settings-field">
            <label htmlFor="emergency-type">{t.emergencyTitle}</label>
            <select id="emergency-type" className="settings-input" value={type} disabled={busy} onChange={(e) => setType(e.target.value)}>
              <option value="in">{t.emergencyTypeIn}</option>
              <option value="out">{t.emergencyTypeOut}</option>
            </select>
          </div>
          <div className="settings-field">
            <label htmlFor="emergency-amount">{t.emergencyAmountBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
            <input id="emergency-amount" className="settings-input" type="number" min="1" inputMode="numeric" value={amount} disabled={busy} aria-invalid={Boolean(error)} onChange={(e) => { setAmount(e.target.value); setError(""); }} />
          </div>
          <div className="settings-field">
            <label htmlFor="emergency-note">{t.emergencyNote}</label>
            <input id="emergency-note" className="settings-input" type="text" placeholder={t.emergencyNotePlaceholder} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button type="submit" className="primary-btn" disabled={busy}>{t.emergencyAdd}</button>
        </form>
      )}
    </section>
  );
}

// ---------- Home: "/" ----------

// Stage 28 banner text with Arabic day pluralization (1 يوم واحد،
// 2 يومين، 3–10 أيام، 11+ يومًا). Shown whenever a season is active,
// regardless of whether a due date is configured.
function seasonBannerText(t, state) {
  const { mode, deferDays } = normalizeSeasonConfig(state);
  const base = mode === "eid" ? "Eid" : "Ramadan";
  const suffix = deferDays === 1 ? "One" : deferDays === 2 ? "Two" : deferDays <= 10 ? "Few" : "Many";
  const key = `seasonBanner${base}${suffix}`;
  return fill(t[key] || t[`seasonBanner${base}`] || "", { days: deferDays });
}

function Home({ state, canEdit, isOwner, userUid = "", onAdvanceMonth, headerProps, onRecordPayment, onClearPayment, onShareRoot, online, fromCache, lang, t, installCard, ledgerId, pendingClaims, onApproveClaim, onRejectClaim, onAddEmergencyEntry, onSavePayoutSplit, onMarkPayoutPartPaid }) {
  const location = useLocation();
  const [payingMember, setPayingMember] = useState(null);
  const [claimToApprove, setClaimToApprove] = useState(null);
  const [claimToReject, setClaimToReject] = useState(null);
  const [receiptToView, setReceiptToView] = useState(null);
  const [claimBusy, setClaimBusy] = useState(false);
  const [approveAmount, setApproveAmount] = useState("");
  const [approveError, setApproveError] = useState("");
  const { savings, clearSavings, progress, monthsRemaining } = useSavingsGoal(userUid);
  const expectedFinishDate = Number.isFinite(monthsRemaining) ? expectedFinishDateFor(monthsRemaining) : null;

  function openApprove(claim) {
    const remaining = Math.max(0, memberDueAmount(state, claim.memberId, claim.month) - memberPaidAmount(state, claim.memberId, claim.month));
    setApproveAmount(String(Math.min(claim.amount || remaining, remaining || claim.amount || 0)));
    setApproveError("");
    setClaimToApprove(claim);
  }

  async function confirmApprove() {
    if (!claimToApprove || claimBusy) return;
    const value = Number(approveAmount);
    if (approveAmount.trim() === "" || !Number.isFinite(value) || value <= 0) {
      setApproveError(t.errPaymentAmount);
      return;
    }
    setClaimBusy(true);
    const ok = await onApproveClaim(claimToApprove, value);
    setClaimBusy(false);
    if (ok) setClaimToApprove(null);
  }

  async function confirmReject() {
    if (!claimToReject || claimBusy) return;
    setClaimBusy(true);
    const ok = await onRejectClaim(claimToReject);
    setClaimBusy(false);
    if (ok) setClaimToReject(null);
  }
  const month = state.currentMonth;
  const scheduledReceiver = state.members[month - 1];
  const auctionWinner = auctionWinnerMember(state);
  const receiver = auctionWinner || scheduledReceiver;
  const info = dueInfo(state, lang);
  const amountLabel = (value) => formatDual(value, state, t);
  const monthTotalDue = totalDueAmount(state, month);
  const lateFeeNow = applicableLateFee(state, month);
  const monthForecast = currentMonthForecast(state);
  const dueDateSet = hasDueDate(state);
  const riskMembers = earlyRiskMembers(state);
  const anomalyList = anomalyMembers(state);
  const riskSectionMembers = [...riskMembers, ...anomalyList.filter((m) => !riskMembers.some((r) => r.id === m.id))];
  const [autoAdvanceDismissedNow, setAutoAdvanceDismissedNow] = useState(false);
  let autoAdvanceStoredDismissed = false;
  try {
    autoAdvanceStoredDismissed = window.localStorage.getItem(`gameya-auto-advance-${ledgerId}-${month}`) === "1";
  } catch {
    autoAdvanceStoredDismissed = false;
  }
  const showAutoAdvance = Boolean(isOwner && state.autoAdvance === true && info && info.diffDays < 0 && month < state.members.length && !autoAdvanceDismissedNow && !autoAdvanceStoredDismissed);

  // Count-up animations. Collected/remaining are money sums, so partial
  // payments count for the part they cover; the stamp counts full pays.
  const collectedThisMonth = state.members.reduce(
    (sum, m) => sum + memberPaidAmount(state, m.id, month),
    0,
  );
  const paidCount = useCountUp(state.members.filter((m) => isPaid(state, m.id, month)).length);
  const totalAmount = useCountUp(monthTotalDue);
  const collectedAmount = useCountUp(collectedThisMonth);
  const remainingAmount = useCountUp(monthTotalDue - collectedThisMonth);

  return (
    <div className="page page-home page-enter" key={location.pathname}>
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} t={t} />

      {installCard && (
        <InstallCard
          visible={installCard.visible}
          ios={installCard.ios}
          onInstall={installCard.onInstall}
          onDismiss={installCard.onDismiss}
          t={t}
        />
      )}

      <AnnouncementBanner state={state} t={t} />

      {showAutoAdvance && (
        <section className="card auto-advance-banner" role="status">
          <p className="announcement-text">{t.autoAdvanceBanner}</p>
          <div className="auto-advance-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={async () => { await onAdvanceMonth?.(); }}
            >
              {t.autoAdvanceNow}
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                try { window.localStorage.setItem(`gameya-auto-advance-${ledgerId}-${month}`, "1"); } catch { /* ignore */ }
                setAutoAdvanceDismissedNow(true);
              }}
            >
              {t.autoAdvanceNotNow}
            </button>
          </div>
        </section>
      )}

      {isSeasonActive(state) && (
        <section className="card auto-advance-banner" role="status" style={{ borderColor: "#ffc400", background: "#fff7e8" }}>
          <p className="announcement-text">{seasonBannerText(t, state)}</p>
        </section>
      )}

      {/* Stage 28: Savings Goal (local-only, per uid) */}
      {userUid && (
        <section className="card savings-card">
          <h2 className="section-title">{t.savingsTitle}</h2>
          {savings && savings.target > 0 ? (
            <div className="savings-display">
              <div className="savings-header">
                <div className="savings-name">{savings.name || t.savingsTitle}</div>
                <button
                  type="button"
                  className="danger-outline-btn small-btn"
                  onClick={() => clearSavings()}
                >
                  {t.savingsClear}
                </button>
              </div>
              <div className="savings-progress">
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.min(progress, 100)}%` }}
                  />
                </div>
                <p className="savings-progress-text">
                  {fill(t.savingsProgressRing, {
                    current: formatMoney(savings.saved),
                    target: formatMoney(savings.target),
                    pct: Math.round(progress),
                  })}
                </p>
              </div>
              <div className="savings-details">
                <div className="savings-detail-row">
                  <span className="savings-label">{t.savingsSaved}:</span>
                  <span className="savings-value">{formatMoney(savings.saved)}</span>
                </div>
                <div className="savings-detail-row">
                  <span className="savings-label">{t.savingsTarget}:</span>
                  <span className="savings-value">{formatMoney(savings.target)}</span>
                </div>
                <div className="savings-detail-row">
                  <span className="savings-label">{t.savingsMonthly}:</span>
                  <span className="savings-value">{formatMoney(savings.monthly)}</span>
                </div>
                {expectedFinishDate && (
                  <div className="savings-detail-row">
                    <span className="savings-label">{t.savingsExpectedFinish}:</span>
                    <span className="savings-value">
                      {expectedFinishDate.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="savings-empty">
              <p>{t.savingsNone}</p>
            </div>
          )}
        </section>
      )}

      {canEdit && pendingClaims && pendingClaims.length > 0 && (
        <section className="card claims-card" aria-label={t.claimPendingTitle}>
          <h2 className="section-title">{t.claimPendingTitle} ({pendingClaims.length})</h2>
          <div className="claims-list">
            {pendingClaims.map((claim) => {
              const member = state.members.find((m) => m.id === claim.memberId);
              const name = member ? member.name : claim.memberId;
              return (
                <div key={claim.id} className="claim-row">
                  {claim.receipt && (
                    <button type="button" className="claim-thumb-btn" onClick={() => setReceiptToView(claim.receipt)} aria-label={t.viewReceipt}>
                      <img className="claim-thumb" src={claim.receipt} alt={t.receiptAlt} width="48" height="48" />
                    </button>
                  )}
                  <div className="claim-info">
                    <span className="claim-name">{name}</span>
                    <span className="small-muted">
                      {fill(t.claimPendingLine, { name, amount: formatMoney(claim.amount), currency: unitForMode(currencyConfigFor(state).mode, t), month: claim.month })}{egpSuffix(claim.amount, currencyConfigFor(state), t)}
                    </span>
                  </div>
                  <div className="claim-actions">
                    <button type="button" className="primary-btn claim-approve-btn" onClick={() => openApprove(claim)}>
                      {t.adminApprove}
                    </button>
                    <button type="button" className="danger-outline-btn claim-reject-btn" onClick={() => setClaimToReject(claim)}>
                      {t.adminReject}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <StatsCard state={state} t={t} />

      <HonourBoard state={state} lang={lang} t={t} showScore={isOwner} />

      <CollectionChart state={state} t={t} />

      <div className="home-grid">
        <section className="card">
          <div className="receiver-top">
            <div>
              <p className="small-muted">
                {fill(t.monthPage, {
                  month,
                  label: monthLabelForLang(state.currentMonthLabel, lang),
                })}
              </p>
              <p className="receiver-label">{t.receiver}</p>
              <h2 className="receiver-name">{receiver ? receiver.name : "—"}</h2>
              {auctionWinner && (
                <p><span className="chip chip-partial">{t.auctionChanged}</span></p>
              )}
            </div>
            <StampCircle
              big={`${paidCount}/${state.members.length}`}
              small={t.paidStampSmall}
              tone="paid"
            />
          </div>

          <div className="hairline" />

          <LeaderRow label={t.totalDue} value={amountLabel(totalAmount)} />
          <LeaderRow label={t.collected} tone="paid" value={amountLabel(collectedAmount)} />
          <LeaderRow label={t.remaining} tone="unpaid" value={amountLabel(remainingAmount)} />
          {auctionWinner && (
            <>
              <LeaderRow label={t.auctionDiscount.replace(/\{amount\}.*/, "").trim()} value={amountLabel(auctionDiscount(state))} />
              <LeaderRow label={t.auctionPayoutAfterDiscount} value={amountLabel(payoutAmount(state))} />
            </>
          )}

          {/* Progress bar */}
          <div className="progress-track" role="progressbar"
               aria-valuenow={paidCount}
               aria-valuemin={0}
               aria-valuemax={state.members.length}
               aria-label={t.progressAria}>
            <div className="progress-fill"
                 style={{ width: `${monthTotalDue > 0 ? Math.min(100, (collectedThisMonth / monthTotalDue) * 100) : 0}%` }} />
          </div>

          {info && <p className="small-muted">{info.label}</p>}

          {isOwner && (
            <div>
              <div className="hairline" />
              <h3 className="section-title">{t.monthForecastTitle}</h3>
              {!dueDateSet ? (
                <p className="small-muted">{t.forecastNeedsDueDate}</p>
              ) : monthForecast.available ? (
                <>
                  <LeaderRow label={t.expectedCompletionPct} value={`${monthForecast.pct}%`} />
                  <LeaderRow label={t.expectedCollected} value={amountLabel(monthForecast.expectedAmount)} />
                  <p className="forecast-basis">{t.forecastBasis}</p>
                </>
              ) : (
                <p className="small-muted">{t.forecastTooEarly}</p>
              )}
            </div>
          )}
        </section>

        <div className="home-col">
          <div className="section-head">
            <h2 className="section-title">{t.notPaidYet}</h2>
            <span className="small-muted">{countWords(lang, t, state.members.length - state.members.filter((m) => isPaid(state, m.id, month)).length, "member")}</span>
          </div>

          <section className="card card-list">
            {state.members.filter((m) => !isPaid(state, m.id, month)).length === 0 ? (
              <p className="empty-text">{t.everyonePaidThisMonth}</p>
            ) : (
              state.members.filter((m) => !isPaid(state, m.id, month)).map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  amountLabel={amountLabel(memberDueAmount(state, member, month))}
                  onPay={setPayingMember}
                  canEdit={canEdit}
                  info={info}
                  remindText={buildReminderText(state, member, info, memberLink(member.id, ledgerId, state.memberToken), lang)}
                  partialRemaining={
                    isPartialPaid(state, member.id, month)
                      ? memberDueAmount(state, member, month) - memberPaidAmount(state, member.id, month)
                      : 0
                  }
                  lateFee={lateFeeNow}
                  state={state}
                  guarantorNode={canEdit ? <GuarantorChip state={state} member={member} lang={lang} t={t} /> : null}
                  t={t}
                />
              ))
            )}
          </section>
        </div>
      </div>

      <EmergencyFundCard state={state} isOwner={isOwner} onAddEntry={onAddEmergencyEntry} t={t} />

      <PayoutSplitSection
        key={`${state.currentMonth}-${(auctionWinnerMember(state) || scheduledReceiver)?.id || ""}-${payoutSplitFor(state, state.currentMonth, (auctionWinnerMember(state) || scheduledReceiver)?.id || "")?.parts.map((p) => `${p.amount}:${p.paidAt || ""}`).join(",") || ""}`}
        state={state}
        isOwner={isOwner}
        onSaveSplit={onSavePayoutSplit}
        onMarkPartPaid={onMarkPayoutPartPaid}
        t={t}
      />

      {isOwner && dueDateSet && (
        <section className="card" aria-label={t.earlyRiskTitle}>
          <h2 className="section-title">{t.earlyRiskTitle}</h2>
          {riskSectionMembers.length === 0 ? (
            <p className="empty-text">{t.earlyRiskEmpty}</p>
          ) : (
            riskSectionMembers.map((member) => {
              const waNumber = normalizePhone(member.phone);
              const remindText = buildReminderText(state, member, info, memberLink(member.id, ledgerId, state.memberToken), lang);
              const waHref = waNumber
                ? `https://wa.me/${waNumber}?text=${encodeURIComponent(remindText)}`
                : `https://wa.me/?text=${encodeURIComponent(remindText)}`;
              return (
                <div key={member.id} className="risk-row">
                  <div className="risk-info">
                    <span className="member-name">{member.name}</span>
                    <p className="reliability-chip-row" style={{ marginTop: 0 }}>
                      <ReliabilityChip state={state} memberId={member.id} t={t} />
                      <AnomalyChip state={state} memberId={member.id} t={t} />
                    </p>
                  </div>
                  <span className="member-amount">{amountLabel(memberDueAmount(state, member, month) - memberPaidAmount(state, member.id, month))}</span>
                  <a
                    className="remind-btn"
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={fill(t.remindMemberAria, { name: member.name })}
                  >
                    {t.remindButton}
                  </a>
                </div>
              );
            })
          )}
        </section>
      )}

      <BottomButton
        label={t.sendLedgerToMembers}
        icon={<ShareIcon />}
        onClick={onShareRoot}
      />

      {payingMember && (
        <PaymentModal
          member={payingMember}
          state={state}
          onClose={() => setPayingMember(null)}
          onConfirm={onRecordPayment}
          onClear={onClearPayment}
          t={t}
        />
      )}

      {claimToApprove && (
        <Modal
          title={fill(t.claimApproveTitle, { name: (state.members.find((m) => m.id === claimToApprove.memberId)?.name || claimToApprove.memberId) })}
          onClose={() => setClaimToApprove(null)}
          onConfirm={confirmApprove}
          confirmLabel={t.adminApprove}
          busy={claimBusy}
          t={t}
        >
          <div className="settings-field" style={{ marginBottom: 0 }}>
            <label htmlFor="claim-approve-amount">{t.claimAmountBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
            <input
              id="claim-approve-amount"
              className="settings-input"
              type="number"
              min="1"
              inputMode="numeric"
              value={approveAmount}
              disabled={claimBusy}
              aria-invalid={Boolean(approveError)}
              onChange={(e) => { setApproveAmount(e.target.value); setApproveError(""); }}
            />
            {approveError && <p className="field-error">{approveError}</p>}
          </div>
        </Modal>
      )}

      {claimToReject && (
        <Modal
          title={fill(t.claimRejectTitle, { name: (state.members.find((m) => m.id === claimToReject.memberId)?.name || claimToReject.memberId) })}
          onClose={() => setClaimToReject(null)}
          onConfirm={confirmReject}
          confirmLabel={t.adminReject}
          confirmVariant="danger"
          busy={claimBusy}
          t={t}
        >
          <p className="modal-text">{t.claimRejectText}</p>
        </Modal>
      )}

      {receiptToView && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setReceiptToView(null); }}>
          <div className="modal-card receipt-full-card" role="dialog" aria-modal="true" aria-label={t.receiptAlt}>
            <h3 className="modal-title">{t.receiptAlt}</h3>
            <img className="receipt-full-img" src={receiptToView} alt={t.receiptAlt} />
            <div className="modal-actions">
              <button type="button" className="ghost-btn" autoFocus onClick={() => setReceiptToView(null)}>
                {t.closeAria}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Members: "/members" ----------

function Members({ state, canEdit, isOwner = false, headerProps, onAdd, onShareMember, online, fromCache, lang, t, ledgerId }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const month = state.currentMonth;
  const paidCount = state.members.filter((m) => isPaid(state, m.id, month)).length;
  const unpaidCount = state.members.length - paidCount;

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    const ok = await onAdd(name);
    if (ok) {
      setName("");
      setOpen(false);
    }
  }

  const filteredMembers = state.members.filter((member) =>
    member.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="page page-enter" key={location.pathname}>
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} t={t} />

      <div className="chips">
        <span className="chip chip-paid">{fill(t.paidCountChip, { count: paidCount })}</span>
        <span className="chip chip-unpaid">{fill(t.pendingCountChip, { count: unpaidCount })}</span>
      </div>

      <HonourBoard state={state} lang={lang} t={t} showScore={isOwner} />

      <input
        type="text"
        className="search-input"
        placeholder={t.searchPlaceholder}
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        style={{ marginTop: "16px" }}
      />

      <section className="card card-table">
        <div className="table-head table-row" aria-hidden="true">
          <span>#</span>
          <span>{t.colMember}</span>
          <span>{t.colTurn}</span>
          <span>{t.colThisMonth}</span>
          <span />
        </div>
        {filteredMembers.length === 0 ? (
          <p className="empty-text">{t.noMemberFound}</p>
        ) : (
          filteredMembers.map((member) => {
            const index = state.members.findIndex((m) => m.id === member.id);
            const role =
              index + 1 < month
                ? t.roleReceived
                : index + 1 === month
                  ? t.roleCurrent
                  : fill(t.monthOf, { n: index + 1 });
            const paid = isPaid(state, member.id, month);
            const partial = isPartialPaid(state, member.id, month);
            const partialRemaining = partial
              ? memberDueAmount(state, member, month) - memberPaidAmount(state, member.id, month)
              : 0;
            const lateFeeNow = applicableLateFee(state, month);
            const openProfile = () => navigate(withLedgerParam(`/member?id=${member.id}`, ledgerId));
            return (
              <div
                key={member.id}
                className={"table-row body-row member-row-link" + (index + 1 === month ? " row-current" : "")}
                role="link"
                tabIndex={0}
                aria-label={fill(t.memberProfileAria, { name: member.name })}
                onClick={openProfile}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openProfile();
                  }
                }}
              >
                <span className="num">{index + 1}</span>
                <span className={"t-name" + (isOwner ? " t-name-stack" : "")}>
                  {member.name}
                  {isOwner && (
                    <>
                      <ReliabilityChip state={state} memberId={member.id} t={t} />
                      <StreakBadge state={state} memberId={member.id} lang={lang} t={t} />
                      <AnomalyChip state={state} memberId={member.id} t={t} />
                    </>
                  )}
                  {canEdit && <GuarantorChip state={state} member={member} lang={lang} t={t} />}
                </span>
                <span className="t-role">{role}</span>
                {partial ? (
                  <span className="chip chip-partial status-partial">
                    {t.partialPaid} · {formatDual(partialRemaining, state, t)}
                  </span>
                ) : (
                  <span className={paid ? "status-paid" : "status-unpaid"}>
                    {paid ? t.statusPaid : t.statusPending}
                    {!paid && lateFeeNow > 0 && (
                      <span className="chip chip-partial member-latefee-chip">
                        {" "}{fill(t.lateFeeChip, { amount: formatMoney(lateFeeNow), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(lateFeeNow, currencyConfigFor(state), t)}
                      </span>
                    )}
                  </span>
                )}
                <span className="member-row-actions">
                  <button
                    type="button"
                    className="share-row-btn"
                    aria-label={fill(t.shareMemberLinkAria, { name: member.name })}
                    onClick={(e) => {
                      e.stopPropagation();
                      onShareMember(member);
                    }}
                  >
                    <ShareIcon />
                  </button>
                  <a
                    className="open-member-link-btn"
                    href={memberLink(member.id, ledgerId, state.memberToken)}
                    aria-label={fill(t.openMemberLinkAria, { name: member.name })}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {t.openLink}
                  </a>
                </span>
              </div>
            );
          })
        )}
      </section>

      {open && canEdit && (
        <form className="card add-form" onSubmit={submit}>
          <label className="add-label" htmlFor="new-member-name">
            {t.newMemberNameLabel}
          </label>
          <input
            id="new-member-name"
            className="add-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.namePlaceholder}
            autoFocus
          />
          <div className="add-actions">
            <button type="submit" className="primary-btn">
              {t.add}
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                setOpen(false);
                setName("");
              }}
            >
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {canEdit && <BottomButton label={t.addMember} onClick={() => setOpen(true)} />}
    </div>
  );
}

function SwapConfirmModal({ a, b, warn, busy, onClose, onConfirm, t }) {
  return (
    <Modal
      title={fill(t.swapConfirmTitle, { a, a2: b })}
      onClose={onClose}
      onConfirm={onConfirm}
      confirmLabel={t.swapTurnsButton}
      busy={busy}
      t={t}
    >
      <p className="modal-text">{fill(t.swapConfirmText, { a, a2: b })}</p>
      {warn && <p className="field-error" role="alert">{t.swapWarnPast}</p>}
    </Modal>
  );
}

// ---------- Schedule: "/schedule" ----------

function Schedule({ state, canEdit, isOwner = false, canSwap, canAuction, onAuctionBid, onAuctionApprove, onAuctionClear, headerProps, onSetPaidForMonth, onSwapTurns, online, fromCache, lang, t, onApplyDraw, onSavePayoutSplit, onMarkPayoutPartPaid }) {
  const location = useLocation();
  const [openMonth, setOpenMonth] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [swapSelection, setSwapSelection] = useState([]);
  const [swapBusy, setSwapBusy] = useState(false);
  const [bidMemberId, setBidMemberId] = useState(state.members[0]?.id || "");
  const [bidAmount, setBidAmount] = useState("");
  const [auctionBusy, setAuctionBusy] = useState(false);
  const [drawProposal, setDrawProposal] = useState(null);
  const [drawBusy, setDrawBusy] = useState(false);
  const hasFutureTurns = state.members.length - state.currentMonth >= 2;
  const latestDraw = lastDraw(state);

  function openDraw() {
    const proposal = generateDrawProposal(state);
    if (proposal) setDrawProposal(proposal);
  }

  async function confirmDraw() {
    if (!drawProposal || drawBusy) return;
    setDrawBusy(true);
    const ok = await onApplyDraw(drawProposal.order, drawProposal.seed);
    setDrawBusy(false);
    if (ok) setDrawProposal(null);
  }
  const auction = auctionForCurrent(state);
  const auctionWinner = auctionWinnerMember(state);
  const sortedBids = auction ? [...auction.bids].sort((a, b) => b.amount - a.amount) : [];

  function toggleSwapSelect(memberId) {
    setSwapSelection((prev) => {
      if (prev.includes(memberId)) return prev.filter((id) => id !== memberId);
      return [...prev.slice(-1), memberId];
    });
  }

  const swapMembers = swapSelection
    .map((id) => state.members.find((m) => m.id === id))
    .filter(Boolean);
  const swapAffectsPastOrCurrent = swapMembers.some(
    (m) => state.members.findIndex((x) => x.id === m.id) + 1 <= state.currentMonth,
  );

  async function submitBid(e) {
    e.preventDefault();
    if (!canAuction || auctionBusy) return;
    const value = Number(bidAmount);
    if (!bidMemberId || bidAmount.trim() === "" || !Number.isFinite(value) || value <= 0) return;
    setAuctionBusy(true);
    const ok = await onAuctionBid(bidMemberId, value);
    setAuctionBusy(false);
    if (ok) setBidAmount("");
  }

  async function approveWinner(memberId) {
    if (!canAuction || auctionBusy) return;
    setAuctionBusy(true);
    await onAuctionApprove(memberId);
    setAuctionBusy(false);
  }

  async function clearAuctionNow() {
    if (!canAuction || auctionBusy) return;
    setAuctionBusy(true);
    await onAuctionClear();
    setAuctionBusy(false);
  }

  async function confirmSwap() {
    if (swapSelection.length !== 2 || swapBusy) return;
    setSwapBusy(true);
    const ok = await onSwapTurns(swapSelection[0], swapSelection[1]);
    setSwapBusy(false);
    if (ok) setSwapSelection([]);
  }

  function pastMonthLabel(month) {
    const currentIndex = ARABIC_MONTHS.indexOf(state.currentMonthLabel);
    const pastIndex =
      (((currentIndex - (state.currentMonth - month)) % 12) + 12) % 12;
    return ARABIC_MONTHS[pastIndex];
  }

  async function toggleHistoryPaid(month, member) {
    const key = `${month}:${member.id}`;
    if (busyKey === key) return;
    setBusyKey(key);
    try {
      // Any recorded amount (full or partial) toggles back to cleared;
      // only a completely unpaid member is marked fully paid here.
      await onSetPaidForMonth(
        month,
        member.id,
        memberPaidAmount(state, member.id, month) === 0,
      );
    } finally {
      setBusyKey(null);
    }
  }

  const pastMonths = Array.from(
    { length: Math.max(0, state.currentMonth - 1) },
    (_, i) => state.currentMonth - 1 - i,
  );

  return (
    <div className="page page-enter" key={location.pathname}>
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} t={t} />
      {(isOwner && hasFutureTurns) || latestDraw ? (
        <section className="card draw-card">
          {latestDraw && (
            <p className="small-muted draw-last">
              {fill(t.lastDrawText, {
                date: new Date(latestDraw.at).toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }),
              })}
            </p>
          )}
          {isOwner && hasFutureTurns && (
            <button type="button" className="primary-btn" onClick={openDraw}>{t.drawButton}</button>
          )}
        </section>
      ) : null}
      <section className="card card-list schedule-card">
        {state.members.map((member, index) => (
          <div
            key={member.id}
            className={"schedule-row" + (index + 1 === state.currentMonth ? " row-current" : "")}
          >
            <span className="schedule-month">{fill(t.monthOf, { n: index + 1 })}</span>
            <span className="leader-dots" aria-hidden="true" />
            <span className="schedule-name">
              {member.name}
              {index + 1 === state.currentMonth && auctionWinner && (
                <span className="chip chip-partial schedule-auction-chip"> {t.auctionChanged}: {auctionWinner.name}</span>
              )}
              {index + 1 === state.currentMonth && (auctionWinner || memberShare(member) === 0.5) && (
                <span className="small-muted schedule-payout"> · {formatDual(payoutAmount(state), state, t)}</span>
              )}
            </span>
            {canSwap && (
              <button
                type="button"
                className={"ghost-btn swap-select-btn" + (swapSelection.includes(member.id) ? " active" : "")}
                aria-pressed={swapSelection.includes(member.id)}
                aria-label={`${t.swapSelect}: ${member.name}`}
                onClick={() => toggleSwapSelect(member.id)}
              >
                {t.swapSelect}
              </button>
            )}
          </div>
        ))}
      </section>

      <PayoutSplitSection
        key={`schedule-${state.currentMonth}-${(auctionWinnerMember(state) || state.members[state.currentMonth - 1])?.id || ""}-${payoutSplitFor(state, state.currentMonth, (auctionWinnerMember(state) || state.members[state.currentMonth - 1])?.id || "")?.parts.map((p) => `${p.amount}:${p.paidAt || ""}`).join(",") || ""}`}
        state={state}
        isOwner={isOwner}
        onSaveSplit={onSavePayoutSplit}
        onMarkPartPaid={onMarkPayoutPartPaid}
        t={t}
      />

      {isOwner && (
        <section className="card future-forecast-card" aria-label={t.futureForecastTitle}>
          <h2 className="section-title">{t.futureForecastTitle}</h2>
          {futureForecast(state).length === 0 ? (
            <p className="empty-text">{t.lastMonthNote}</p>
          ) : (
            <>
              {futureForecast(state).map((row) => (
                <div key={row.month} className="risk-row">
                  <div className="risk-info">
                    <span className="member-name">{row.receiver ? row.receiver.name : "—"}</span>
                    <span className="small-muted">
                      {fill(t.monthOf, { n: row.month })} · {t.receiver}
                    </span>
                  </div>
                  <span className="member-amount">
                    {t.expectedCollected}: {formatDual(row.expectedAmount, state, t)}
                  </span>
                </div>
              ))}
              <p className="forecast-basis">{t.forecastBasis}</p>
            </>
          )}
        </section>
      )}

      {(canAuction || auction) && (
        <section className="card auction-card">
          <h2 className="section-title">{t.auctionTitle}</h2>
          {auctionWinner ? (
            <p className="small-muted">
              {fill(t.auctionWinner, { name: auctionWinner.name })} · {fill(t.auctionDiscount, { amount: formatMoney(auctionDiscount(state)), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(auctionDiscount(state), currencyConfigFor(state), t)} · {t.auctionPayoutAfterDiscount}: {formatDual(payoutAmount(state), state, t)}
            </p>
          ) : null}
          {sortedBids.length === 0 ? (
            <p className="empty-text">{t.auctionNoBids}</p>
          ) : (
            <div className="auction-bids">
              {sortedBids.map((bid, i) => {
                const bidder = state.members.find((m) => m.id === bid.memberId);
                return (
                  <div key={`${bid.memberId}-${bid.at}-${i}`} className="auction-bid-row">
                    <span className="auction-bid-name">{bidder ? bidder.name : bid.memberId}</span>
                    <span className="small-muted">{formatDual(bid.amount, state, t)}</span>
                    {canAuction && (
                      <button type="button" className="ghost-btn auction-approve-btn" disabled={auctionBusy} onClick={() => approveWinner(bid.memberId)}>
                        {t.auctionApproveWinner}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {canAuction && (
            <>
              <form className="add-form auction-bid-form" onSubmit={submitBid}>
                <div className="settings-field">
                  <label htmlFor="auction-bid-member">{t.auctionBidMember}</label>
                  <select id="auction-bid-member" className="settings-input" value={bidMemberId} disabled={auctionBusy} onChange={(e) => setBidMemberId(e.target.value)}>
                    {state.members.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
                <div className="settings-field">
                  <label htmlFor="auction-bid-amount">{t.auctionBidAmountBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
                  <input id="auction-bid-amount" className="settings-input" type="number" min="1" inputMode="numeric" value={bidAmount} disabled={auctionBusy} onChange={(e) => setBidAmount(e.target.value)} />
                </div>
                <button type="submit" className="primary-btn" disabled={auctionBusy}>{t.auctionAddBid}</button>
              </form>
              {auction && (auction.bids.length > 0 || auction.winnerId) && (
                <button type="button" className="danger-outline-btn auction-clear-btn" disabled={auctionBusy} onClick={clearAuctionNow}>
                  {t.auctionClear}
                </button>
              )}
            </>
          )}
        </section>
      )}

      {drawProposal && (
        <Modal
          title={t.drawTitle}
          onClose={() => setDrawProposal(null)}
          onConfirm={confirmDraw}
          confirmLabel={t.drawApply}
          busy={drawBusy}
          t={t}
        >
          <p className="modal-text">{t.drawConfirmText}</p>
          <p className="small-muted">{t.drawFutureOnly}</p>
          <div className="draw-list">
            {drawProposal.order.slice(state.currentMonth).map((id, i) => {
              const member = state.members.find((m) => m.id === id);
              return (
                <div key={id} className="draw-row" style={{ animationDelay: `${i * 350}ms` }}>
                  <span>{fill(t.monthOf, { n: state.currentMonth + i + 1 })}</span>
                  <span className="leader-dots" aria-hidden="true" />
                  <span className="member-name">{member ? member.name : id}</span>
                </div>
              );
            })}
          </div>
          <button type="button" className="ghost-btn" disabled={drawBusy} onClick={openDraw}>{t.drawAgain}</button>
        </Modal>
      )}

      {canSwap && swapSelection.length === 2 && (
        <SwapConfirmModal
          a={swapMembers[0]?.name || ""}
          b={swapMembers[1]?.name || ""}
          warn={swapAffectsPastOrCurrent}
          busy={swapBusy}
          onClose={() => setSwapSelection([])}
          onConfirm={confirmSwap}
          t={t}
        />
      )}

      <section className="history-section">
        <h2 className="section-title history-section-title">
          {t.pastMonthsTitle}
        </h2>
        {state.currentMonth <= 1 ? (
          <p className="small-muted history-empty">{t.noPastMonths}</p>
        ) : (
          pastMonths.map((month) => {
            const open = openMonth === month;
            const paidCount = state.members.filter((m) =>
              isPaid(state, m.id, month),
            ).length;
            const collected = state.members.reduce(
              (sum, m) => sum + memberPaidAmount(state, m.id, month),
              0,
            );
            const receiver = state.members[month - 1]?.name || "—";
            return (
              <section key={month} className="card history-card">
                <button
                  type="button"
                  id={`history-head-${month}`}
                  className="history-head"
                  aria-expanded={open}
                  aria-controls={`history-body-${month}`}
                  onClick={() =>
                    setOpenMonth((prev) => (prev === month ? null : month))
                  }
                >
                  <span className="history-head-top">
                    <span className="history-title">
                      {fill(t.monthAndLabel, {
                        month,
                        label: monthLabelForLang(pastMonthLabel(month), lang),
                      })}
                    </span>
                    <svg
                      className={`history-chevron${open ? " open" : ""}`}
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </span>
                  <span className="history-sub">{fill(t.historyReceiver, { receiver })}</span>
                  <span className="history-summary">
                    {fill(t.historySummary, {
                      paid: paidCount,
                      total: state.members.length,
                      amount: formatMoney(collected),
                      currency: unitForMode(currencyConfigFor(state).mode, t),
                    })}{monthCollectedSuffix(state, month, t)}
                  </span>
                </button>
                {open && (
                  <div
                    id={`history-body-${month}`}
                    className="history-body"
                    role="region"
                    aria-labelledby={`history-head-${month}`}
                  >
                    <div className="history-rows">
                      {state.members.map((member) => {
                        const paid = isPaid(state, member.id, month);
                        const partial = isPartialPaid(state, member.id, month);
                        const partialRemaining = partial
                          ? memberDueAmount(state, member, month) - memberPaidAmount(state, member.id, month)
                          : 0;
                        const key = `${month}:${member.id}`;
                        const statusText = paid
                          ? t.statusPaid
                          : partial
                            ? `${t.partialPaid} · ${formatDual(partialRemaining, state, t)}`
                            : t.statusPending;
                        return (
                          <div key={member.id} className="history-row">
                            <span className="history-name">{member.name}</span>
                            {canEdit ? (
                              <button
                                type="button"
                                className={`pay-toggle-btn ${paid ? "toggle-paid" : partial ? "toggle-partial" : "toggle-unpaid"}`}
                                aria-pressed={paid}
                                aria-label={fill(t.togglePaymentAria, { name: member.name })}
                                disabled={busyKey === key}
                                onClick={() =>
                                  toggleHistoryPaid(month, member)
                                }
                              >
                                {statusText}
                              </button>
                            ) : (
                              <span
                                className={
                                  partial
                                    ? "chip chip-partial history-status"
                                    : paid
                                      ? "chip chip-paid history-status"
                                      : "chip chip-unpaid history-status"
                                }
                              >
                                {statusText}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            );
          })
        )}
      </section>
    </div>
  );
}

// ---------- Member view: "/view?m=<memberId>" ----------

function MemberView({ state, needsSetup, loadError, onRetry, online, fromCache, lang, t, ledgerId, showToast, onCreateClaim }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const wanted = params.get("m");
  const [myClaim, setMyClaim] = useState(null);
  const [claimFormOpen, setClaimFormOpen] = useState(false);
  const [claimAmount, setClaimAmount] = useState("");
  const [claimFile, setClaimFile] = useState(null);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState("");
  const receiptInputRef = useRef(null);

  useEffect(() => {
    if (!wanted) return undefined;
    return subscribePaymentClaim(ledgerId, wanted, state.currentMonth, setMyClaim, () => setMyClaim(null));
  }, [ledgerId, wanted, state.currentMonth]);

  async function submitClaim() {
    if (!wanted || claimBusy) return;
    const value = Number(claimAmount);
    const remainingAmt = Math.max(0, memberDueAmount(state, wanted, state.currentMonth) - memberPaidAmount(state, wanted, state.currentMonth));
    if (claimAmount.trim() === "" || !Number.isFinite(value) || value <= 0 || value > remainingAmt) {
      setClaimError(t.errPaymentAmount);
      return;
    }
    setClaimBusy(true);
    setClaimError("");
    const result = await onCreateClaim({ memberId: wanted, month: state.currentMonth, amount: value, file: claimFile });
    setClaimBusy(false);
    if (result.ok) {
      setClaimFormOpen(false);
      setClaimFile(null);
      if (receiptInputRef.current) receiptInputRef.current.value = "";
    } else {
      setClaimError(result.errorText || t.writeError);
    }
  }
  const tokenInLink = params.get("k");
  // Token gate: once a ledger has a memberToken, a missing/mismatched k
  // shows no member data at all. Ledgers without a token yet (family
  // before its claim) keep working with the old token-less links.
  const tokenInvalid = Boolean(state.memberToken) && tokenInLink !== state.memberToken;
  const member = wanted ? state.members.find((m) => m.id === wanted) : null;
  const slipWinner = auctionWinnerMember(state);
  const total = member ? payoutAmount(state, member, Boolean(slipWinner && slipWinner.id === member.id)) : totalBaseDueAmount(state);
  const receiveAmount = useCountUp(total);

  if (tokenInvalid) {
    return (
      <div className="page page-view page-enter" key={location.pathname}>
        <header className="view-head">
          <h1 className="app-title">{t.defaultLedgerName}</h1>
          <span className="view-badge">
            <EyeIcon />
            {t.viewOnly}
          </span>
        </header>
        <OfflineBanner online={online} fromCache={fromCache} t={t} />
        <section className="card slip-card">
          <h2 className="slip-turn">{t.invalidTokenTitle}</h2>
          <p>{t.invalidTokenText}</p>
        </section>
      </div>
    );
  }

  if (!member) {
    return (
      <div className="page page-view page-enter" key={location.pathname}>
        <header className="view-head">
          <h1 className="app-title">{state.name || t.defaultLedgerName}</h1>
          <span className="view-badge">
            <EyeIcon />
            {t.viewOnly}
          </span>
        </header>
        <OfflineBanner online={online} fromCache={fromCache} t={t} />
        <section className="card slip-card">
          <h2 className="slip-turn">{t.invalidLinkTitle}</h2>
          <p>{t.invalidLinkText}</p>
        </section>
      </div>
    );
  }

  const month = state.currentMonth;
  const myTurn = state.members.findIndex((m) => m.id === member.id) + 1;
  const paidThisMonth = isPaid(state, member.id, month);
  const paidAmtThisMonth = memberPaidAmount(state, member.id, month);
  const partialThisMonth = isPartialPaid(state, member.id, month);
  const info = dueInfo(state, lang);
  const turnText =
    myTurn > month
      ? fill(t.turnMonthsLeft, { count: countWords(lang, t, myTurn - month, "month") })
      : myTurn === month
        ? t.turnThisMonth
        : t.turnAlreadyReceived;
  const updated = new Date(state.lastUpdated).toLocaleString(
    lang === "en" ? "en-US" : "ar-EG-u-nu-latn",
    {
      day: "numeric",
      month: "long",
      hour: "numeric",
      minute: "2-digit",
    },
  );

  return (
    <div className="page page-view page-enter" key={location.pathname}>
      <header className="view-head">
        <h1 className="app-title">{state.name || t.defaultLedgerName}</h1>
        <span className="view-badge">
          <EyeIcon />
          {t.viewOnly}
        </span>
      </header>

      <OfflineBanner online={online} fromCache={fromCache} t={t} />
      {loadError && <ErrorBanner onRetry={onRetry} t={t} />}
      {needsSetup && <DemoBanner t={t} />}
      <AnnouncementBanner state={state} t={t} />

      <section className="card slip-card">
        <p className="small-muted">{fill(t.memberSlipLabel, { name: member.name })}</p>
        <h2 className="slip-turn">{fill(t.yourTurnMonth, { n: myTurn })}</h2>
        <p className="slip-left">{turnText}</p>

        <LeaderRow
          label={t.youWillReceive}
          value={formatDual(receiveAmount, state, t)}
        />
        {slipWinner && (
          <>
            <LeaderRow label={t.auctionWinner.replace(/:.*/, "")} value={slipWinner.name} />
            {slipWinner.id === member.id && (
              <LeaderRow label={t.auctionDiscount.replace(/\{amount\}.*/, "").trim()} value={formatDual(auctionDiscount(state), state, t)} />
            )}
          </>
        )}
        {emergencyFund(state).enabled && (
          <LeaderRow
            label={t.emergencyBalance}
            value={formatDual(emergencyFund(state).balance, state, t)}
          />
        )}
        {myTurn === month && payoutSplitFor(state, month, member.id) && (
          <>
            {payoutSplitFor(state, month, member.id).parts.map((part, i) => (
              <LeaderRow
                key={i}
                label={`${fill(t.payoutSplitPart, { n: i + 1 })} · ${part.dueDate}`}
                value={`${formatDual(part.amount, state, t)} · ${part.paidAt ? t.payoutSplitPaid : t.payoutSplitUnpaid}`}
              />
            ))}
          </>
        )}
        {partialThisMonth && (
          <>
            <LeaderRow
              label={t.collected}
              value={formatDualForEntry(paidAmtThisMonth, state.payments?.[month]?.[member.id], state, t)}
            />
            <LeaderRow
              label={t.remaining}
              value={formatDual(memberDueAmount(state, member, month) - paidAmtThisMonth, state, t)}
            />
          </>
        )}

        <div className="slip-divider" aria-hidden="true">
          <span className="notch notch-start" />
          <span className="notch notch-end" />
        </div>

        <div className="slip-pay-row">
          <p className="slip-pay-text">
            {fill(t.thisMonthInstalment, {
              amount: formatMoney(memberDueAmount(state, member, month)),
              currency: unitForMode(currencyConfigFor(state).mode, t),
            })}{egpSuffix(memberDueAmount(state, member, month), currencyConfigFor(state), t)}
          </p>
          {paidThisMonth ? (
            <>
              <StampCircle big={t.paidStamp} tone="paid" className="stamp-sm" />
              <span className="member-stamp">{t.paidStampCheck}</span>
            </>
          ) : partialThisMonth ? (
            <span className="chip chip-partial">
              {t.partialPaid} · {fill(t.remainingAmountText, { amount: formatMoney(memberDueAmount(state, member, month) - paidAmtThisMonth), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(memberDueAmount(state, member, month) - paidAmtThisMonth, currencyConfigFor(state), t)}
            </span>
          ) : (
            <StampCircle big={t.statusPending} tone="unpaid" className="stamp-sm" />
          )}
        </div>
        {!paidThisMonth && applicableLateFee(state, month) > 0 && (
          <p><span className="chip chip-partial">{fill(t.lateFeeChip, { amount: formatMoney(applicableLateFee(state, month)), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(applicableLateFee(state, month), currencyConfigFor(state), t)}</span></p>
        )}
        {!paidThisMonth && info && (
          <p className={`small-muted note-${info.tone}`} style={{ marginTop: 8 }}>
            {info.text}
          </p>
        )}
        {!paidThisMonth && myClaim?.status === "pending" && (
          <p className="chip chip-partial claim-state-chip" role="status">{t.claimPendingState}</p>
        )}
        {!paidThisMonth && myClaim?.status === "approved" && (
          <p className="chip chip-paid claim-state-chip" role="status">{t.claimApprovedState}</p>
        )}
        {!paidThisMonth && myClaim?.status === "rejected" && (
          <p className="small-muted" role="status">{t.claimRejectedState}</p>
        )}
        {!paidThisMonth && (!myClaim || myClaim.status === "rejected") && (
          <div className="claim-member-action">
            <button
              type="button"
              className="primary-btn claim-paid-btn"
              onClick={() => {
                setClaimAmount(String(Math.max(0, memberDueAmount(state, member, month) - paidAmtThisMonth)));
                setClaimError("");
                setClaimFormOpen(true);
              }}
            >
              {t.claimPaidButton}
            </button>
          </div>
        )}
        {paidThisMonth && myClaim?.status === "approved" && (
          <p className="chip chip-paid claim-state-chip" role="status">{t.claimApprovedState}</p>
        )}
      </section>

      {claimFormOpen && (
        <Modal
          title={t.claimPaidButton}
          onClose={() => setClaimFormOpen(false)}
          onConfirm={submitClaim}
          confirmLabel={t.claimSendButton}
          busy={claimBusy}
          t={t}
        >
          <div className="settings-field">
            <label htmlFor="member-claim-amount">{t.claimAmountBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
            <input
              id="member-claim-amount"
              className="settings-input"
              type="number"
              min="1"
              inputMode="numeric"
              value={claimAmount}
              disabled={claimBusy}
              aria-invalid={Boolean(claimError)}
              onChange={(e) => { setClaimAmount(e.target.value); setClaimError(""); }}
            />
          </div>
          <div className="settings-field" style={{ marginBottom: 0 }}>
            <label htmlFor="member-claim-receipt">{t.claimReceiptLabel}</label>
            <input
              id="member-claim-receipt"
              ref={receiptInputRef}
              className="settings-input"
              type="file"
              accept="image/*"
              disabled={claimBusy}
              onChange={(e) => { setClaimFile(e.target.files?.[0] || null); setClaimError(""); }}
            />
            <p className="small-muted" style={{ margin: 0 }}>{t.claimReceiptHint}</p>
            {claimError && <p className="field-error" role="alert">{claimError}</p>}
          </div>
        </Modal>
      )}

      <PushRemindersCard ledgerId={ledgerId} memberId={member.id} lang={lang} t={t} showToast={showToast} />

      <section className="card roles-card">
        <h2 className="roles-title">{t.rolesTitle}</h2>
        {state.members.map((m, index) => {
          const isYou = m.id === member.id;
          const isCurrent = index + 1 === month;
          const cls = isYou ? "role-row-you" : isCurrent ? "role-row-current" : "";
          return (
            <div key={m.id} className={`role-row ${cls}`}>
              <span>
                {fill(t.monthAndLabel, { month: index + 1, label: m.name })}
                {isYou ? t.roleYouSuffix : ""}
                {slipWinner && slipWinner.id === m.id && index + 1 === month ? ` (${t.auctionChanged})` : ""}
              </span>
              <span className="leader-dots" aria-hidden="true" />
              <span className="num">{index + 1}</span>
            </div>
          );
        })}
      </section>

      <p className="updated-text">{fill(t.lastUpdatedByManager, { date: updated })}</p>
    </div>
  );
}

// ---------- Settings: "/settings" (manager only) ----------

// Centered confirmation dialog. Focus starts on the cancel button and
// Escape (or clicking the overlay) closes it.
function Modal({ title, children, onClose, onConfirm, confirmLabel, confirmVariant = "primary", busy = false, confirmDisabled = false, t }) {
  const cancelRef = useRef(null);

  useEffect(() => {
    if (cancelRef.current) cancelRef.current.focus();
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={title}>
        <h3 className="modal-title">{title}</h3>
        {children}
        <div className="modal-actions">
          <button
            type="button"
            ref={cancelRef}
            className="ghost-btn"
            disabled={busy}
            onClick={onClose}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            className={confirmVariant === "danger" ? "danger-btn" : "primary-btn"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Modal for recording a (possibly partial) payment: the amount input is
// prefilled with whatever is still remaining for this month. Confirming
// records alreadyPaid + entered (capped in the store); cancel/Esc writes
// nothing. A partial amount can instead be cleared in one tap, back to
// unpaid (the store logs it as an undo).
function PaymentModal({ member, state, onClose, onConfirm, onClear, t }) {
  const due = memberDueAmount(state, member, state.currentMonth);
  const already = memberPaidAmount(state, member.id, state.currentMonth);
  const remaining = Math.max(0, due - already);
  const isPartial = already > 0 && already < due;
  const lateFeeNow = applicableLateFee(state, state.currentMonth);
  const [amount, setAmount] = useState(String(remaining));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    const value = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(value) || value <= 0) {
      setError(t.errPaymentAmount);
      return;
    }
    setBusy(true);
    const ok = await onConfirm(member.id, value);
    setBusy(false);
    if (ok) onClose();
  }

  async function handleClear() {
    if (!onClear) return;
    setBusy(true);
    const ok = await onClear(member.id);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal
      title={fill(t.memberSlipLabel, { name: member.name })}
      onClose={onClose}
      onConfirm={handleConfirm}
      confirmLabel={t.markPaidButton}
      busy={busy}
      t={t}
    >
      <div className="settings-field" style={{ marginBottom: 0 }}>
        <label htmlFor="payment-amount">{t.paymentAmountLabel}</label>
        <input
          id="payment-amount"
          className="settings-input"
          type="number"
          min="1"
          inputMode="numeric"
          value={amount}
          disabled={busy}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "payment-amount-error" : undefined}
          autoFocus
          onChange={(e) => {
            setAmount(e.target.value);
            setError("");
          }}
        />
        {error && (
          <p className="field-error" id="payment-amount-error">{error}</p>
        )}
        <p className="small-muted" style={{ margin: 0 }}>
          {fill(t.remainingAmountText, { amount: formatMoney(remaining), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(remaining, currencyConfigFor(state), t)}
        </p>
        {lateFeeNow > 0 && (
          <p className="small-muted" style={{ margin: 0 }}>
            <span className="chip chip-partial">{fill(t.lateFeeChip, { amount: formatMoney(lateFeeNow), currency: unitForMode(currencyConfigFor(state).mode, t) })}{egpSuffix(lateFeeNow, currencyConfigFor(state), t)}</span>
          </p>
        )}
        {isPartial && onClear && (
          <button
            type="button"
            className="danger-outline-btn payment-clear-btn"
            disabled={busy}
            onClick={handleClear}
          >
            {t.clearPartialPayment}
          </button>
        )}
      </div>
    </Modal>
  );
}

// QR code for a member's personal link, generated locally (offline-safe).
function QrModal({ member, ledgerId, memberToken, onClose, t }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(memberLink(member.id, ledgerId, memberToken), {
      width: 220,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [member, ledgerId, memberToken]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card qr-card" role="dialog" aria-modal="true" aria-label={fill(t.qrTitle, { name: member.name })}>
        <h3 className="modal-title">{member.name}</h3>
        {src && <img className="qr-img" src={src} width="220" height="220" alt={fill(t.qrTitle, { name: member.name })} />}
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={onClose} autoFocus>
            {t.closeAria}
          </button>
        </div>
      </div>
    </div>
  );
}

// Section 2: ledger basics, saved together with one button.
function SettingsDataForm({ state, onSave, canEdit, isOwner = false, lang, t }) {
  const ledgerName = state.name || t.defaultLedgerName;
  const [name, setName] = useState(ledgerName);
  const [amount, setAmount] = useState(String(state.monthlyAmount ?? ""));
  const [monthNum, setMonthNum] = useState(String(state.currentMonth ?? ""));
  const [monthLabel, setMonthLabel] = useState(
    state.currentMonthLabel || ARABIC_MONTHS[0],
  );
  const [dueMode, setDueMode] = useState(
    ["none", "fixed", "date"].includes(state.dueMode) ? state.dueMode : "none",
  );
  const [dueDay, setDueDay] = useState(() => {
    const day = Number(state.dueDay);
    return Number.isInteger(day) && day >= 1 && day <= 31 ? String(day) : "1";
  });
  const [dueDate, setDueDate] = useState(
    typeof state.dueDate === "string" ? state.dueDate : "",
  );
  const initialCurrency = currencyConfigFor(state);
  const [currencyMode, setCurrencyMode] = useState(initialCurrency.mode);
  const [currencyRate, setCurrencyRate] = useState(initialCurrency.rate === null ? "" : String(initialCurrency.rate));
  const [currencyRateDate, setCurrencyRateDate] = useState(initialCurrency.rateUpdatedAt || "");
  const [lateEnabled, setLateEnabled] = useState(state.lateFee?.enabled === true);
  const [lateAmount, setLateAmount] = useState(String(state.lateFee?.amount ?? 0));
  const [lateGrace, setLateGrace] = useState(String(state.lateFee?.graceDays ?? 0));
  const [autoAdvanceOn, setAutoAdvanceOn] = useState(state.autoAdvance === true);
  const initialSeason = normalizeSeasonConfig(state);
  const [seasonMode, setSeasonMode] = useState(initialSeason.mode);
  const [seasonDeferDays, setSeasonDeferDays] = useState(String(initialSeason.deferDays));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Keep the form in sync with the ledger unless the manager is typing.
  const ledgerSnapshot = [
    state.name || "",
    state.monthlyAmount ?? "",
    state.currentMonth ?? "",
    state.currentMonthLabel || "",
    state.dueMode || "",
    state.dueDay ?? "",
    state.dueDate || "",
    state.lateFee?.enabled ? "1" : "0",
    state.lateFee?.amount ?? "",
    state.lateFee?.graceDays ?? "",
    state.autoAdvance ? "1" : "0",
    state.currencyMode || "EGP",
    state.currencyRate ?? "",
    state.currencyRateUpdatedAt || "",
    state.season || state.seasonMode || "",
    state.seasonDeferDays ?? state.deferDays ?? "",
  ].join("|");
  const [prevSnapshot, setPrevSnapshot] = useState(ledgerSnapshot);
  if (ledgerSnapshot !== prevSnapshot) {
    setPrevSnapshot(ledgerSnapshot);
    if (!dirty) {
      setName(state.name || t.defaultLedgerName);
      setAmount(String(state.monthlyAmount ?? ""));
      setMonthNum(String(state.currentMonth ?? ""));
      setMonthLabel(state.currentMonthLabel || ARABIC_MONTHS[0]);
      setDueMode(
        ["none", "fixed", "date"].includes(state.dueMode)
          ? state.dueMode
          : "none",
      );
      setDueDay(() => {
        const day = Number(state.dueDay);
        return Number.isInteger(day) && day >= 1 && day <= 31
          ? String(day)
          : "1";
      });
      setDueDate(typeof state.dueDate === "string" ? state.dueDate : "");
      setLateEnabled(state.lateFee?.enabled === true);
      setLateAmount(String(state.lateFee?.amount ?? 0));
      setLateGrace(String(state.lateFee?.graceDays ?? 0));
      setAutoAdvanceOn(state.autoAdvance === true);
      const syncedCurrency = currencyConfigFor(state);
      setCurrencyMode(syncedCurrency.mode);
      setCurrencyRate(syncedCurrency.rate === null ? "" : String(syncedCurrency.rate));
      setCurrencyRateDate(syncedCurrency.rateUpdatedAt || "");
      const syncedSeason = normalizeSeasonConfig(state);
      setSeasonMode(syncedSeason.mode);
      setSeasonDeferDays(String(syncedSeason.deferDays));
    }
  }

  function markDirty() {
    setDirty(true);
  }

  async function submit(e) {
    e.preventDefault();
    if (!canEdit) return;
    const nextErrors = {};
    const cleanName = name.trim();
    if (!cleanName) nextErrors.name = t.errLedgerName;
    const amountValue = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(amountValue) || amountValue < 1) {
      nextErrors.amount = t.errAmount;
    }
    const monthValue = Number(monthNum);
    if (
      monthNum.trim() === "" ||
      !Number.isInteger(monthValue) ||
      monthValue < 1 ||
      monthValue > state.members.length
    ) {
      nextErrors.monthNum = fill(t.errMonthNumber, { max: state.members.length });
    }
    if (!ARABIC_MONTHS.includes(monthLabel)) {
      nextErrors.monthLabel = t.errMonthName;
    }
    let dueDayValue = null;
    let dueDateValue = null;
    if (dueMode === "fixed") {
      dueDayValue = Number(dueDay);
      if (!Number.isInteger(dueDayValue) || dueDayValue < 1 || dueDayValue > 31) {
        nextErrors.dueDay = t.errDueDay;
      }
    } else if (dueMode === "date") {
      dueDateValue = dueDate;
      let validDueDate = false;
      if (typeof dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        const [y, m, d] = dueDate.split("-").map(Number);
        const parsed = new Date(y, m - 1, d);
        validDueDate =
          parsed.getFullYear() === y &&
          parsed.getMonth() === m - 1 &&
          parsed.getDate() === d;
      }
      if (!validDueDate) {
        nextErrors.dueDate = t.errDueDate;
      }
    }
    const lateAmountValue = Number(lateAmount);
    const lateGraceValue = Number(lateGrace);
    if (lateAmount.trim() === "" || !Number.isFinite(lateAmountValue) || lateAmountValue < 0 || (lateEnabled && lateAmountValue < 1)) {
      nextErrors.lateAmount = t.errAmount;
    }
    if (lateGrace.trim() === "" || !Number.isInteger(lateGraceValue) || lateGraceValue < 0 || lateGraceValue > 365) {
      nextErrors.lateGrace = t.errAmount;
    }
    // Stage 28: owner-only season fields.
    let seasonToSave = null;
    if (isOwner) {
      const seasonModeValue = seasonMode;
      if (seasonModeValue !== "none" && seasonModeValue !== "ramadan" && seasonModeValue !== "eid") {
        nextErrors.seasonMode = t.errSeasonMode;
      }
      const seasonDeferDaysValue = Number(seasonDeferDays);
      if (
        seasonModeValue !== "none" &&
        (seasonDeferDaysValue === "" || seasonDeferDaysValue === undefined || seasonDeferDaysValue === null || !Number.isInteger(seasonDeferDaysValue) || seasonDeferDaysValue < 0 || seasonDeferDaysValue > 30)
      ) {
        nextErrors.seasonDeferDays = t.errSeasonDeferDays;
      }
      // Season to submit to the ledger.
      seasonToSave = { mode: seasonMode, deferDays: seasonMode === "none" ? 0 : Number(seasonDeferDays) };
    }
    // Stage 27: owner-only currency + manual rate (never fetched).
    let currencyRateValue = null;
    let currencyRateDateValue = null;
    if (isOwner && currencyMode !== "EGP") {
      currencyRateValue = Number(currencyRate);
      currencyRateDateValue = currencyRateDate;
      let validRateDate = false;
      if (typeof currencyRateDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(currencyRateDate)) {
        const [y, m, d] = currencyRateDate.split("-").map(Number);
        const parsed = new Date(y, m - 1, d);
        validRateDate = parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d;
      }
      if (currencyRate.trim() === "" || !Number.isFinite(currencyRateValue) || currencyRateValue <= 0 || !validRateDate) {
        nextErrors.currencyRate = t.errCurrencyRate;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    const ok = await onSave({
      name: cleanName,
      monthlyAmount: amountValue,
      currentMonth: monthValue,
      currentMonthLabel: monthLabel,
      dueMode,
      dueDay: dueMode === "fixed" ? dueDayValue : null,
      dueDate: dueMode === "date" ? dueDateValue : null,
      lateFee: { enabled: lateEnabled, amount: lateAmountValue, graceDays: lateGraceValue },
      autoAdvance: autoAdvanceOn,
      ...(isOwner
        ? {
            currencyMode,
            currencyRate: currencyMode === "EGP" ? null : currencyRateValue,
            currencyRateUpdatedAt: currencyMode === "EGP" ? null : currencyRateDateValue,
            ...(seasonToSave && { season: seasonToSave.mode, seasonDeferDays: seasonToSave.deferDays }),
          }
        : {}),
    });
    setSaving(false);
    if (ok) setDirty(false);
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="settings-field">
        <label htmlFor="settings-name">{t.ledgerNameLabel}</label>
        <input
          id="settings-name"
          className="settings-input"
          disabled={!canEdit}
          type="text"
          value={name}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "settings-name-error" : undefined}
          onChange={(e) => {
            markDirty();
            setName(e.target.value);
          }}
        />
        {errors.name && (
          <p className="field-error" id="settings-name-error">{errors.name}</p>
        )}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-amount">{t.monthlyAmountBaseLabel} ({unitForMode(currencyMode, t)})</label>
        <input
          id="settings-amount"
          className="settings-input"
          disabled={!canEdit}
          type="number"
          min="1"
          inputMode="numeric"
          value={amount}
          aria-invalid={Boolean(errors.amount)}
          aria-describedby={errors.amount ? "settings-amount-error" : undefined}
          onChange={(e) => {
            markDirty();
            setAmount(e.target.value);
          }}
        />
        {errors.amount && (
          <p className="field-error" id="settings-amount-error">{errors.amount}</p>
        )}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-currency-mode">{t.currencyModeLabel}</label>
        <select
          id="settings-currency-mode"
          className="settings-input"
          disabled={!canEdit || !isOwner}
          value={currencyMode}
          aria-invalid={Boolean(errors.currencyRate)}
          aria-describedby={errors.currencyRate ? "settings-currency-rate-error" : undefined}
          onChange={(e) => { markDirty(); setCurrencyMode(e.target.value); }}
        >
          <option value="EGP">{t.currencyModeEgp}</option>
          <option value="USD">{t.currencyModeUsd}</option>
          <option value="GOLD_GRAM">{t.currencyModeGold}</option>
        </select>
      </div>

      {currencyMode !== "EGP" && (
        <>
          <div className="settings-field">
            <label htmlFor="settings-currency-rate">{t.currencyRateLabel}</label>
            <input
              id="settings-currency-rate"
              className="settings-input"
              disabled={!canEdit || !isOwner}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={currencyRate}
              aria-invalid={Boolean(errors.currencyRate)}
              aria-describedby={errors.currencyRate ? "settings-currency-rate-error" : "settings-currency-rate-hint"}
              onChange={(e) => { markDirty(); setCurrencyRate(e.target.value); }}
            />
            <p className="small-muted" id="settings-currency-rate-hint">{t.currencyRateHint}</p>
          </div>
          <div className="settings-field">
            <label htmlFor="settings-currency-rate-date">{t.currencyRateUpdatedAtLabel}</label>
            <input
              id="settings-currency-rate-date"
              className="settings-input"
              disabled={!canEdit || !isOwner}
              type="date"
              value={currencyRateDate}
              aria-invalid={Boolean(errors.currencyRate)}
              aria-describedby={errors.currencyRate ? "settings-currency-rate-error" : undefined}
              onChange={(e) => { markDirty(); setCurrencyRateDate(e.target.value); }}
            />
            {errors.currencyRate && <p className="field-error" id="settings-currency-rate-error">{errors.currencyRate}</p>}
            {Number.isFinite(Number(amount)) && Number(amount) > 0 && Number(currencyRate) > 0 && currencyRateDate && (
              <p className="small-muted">
                {formatDual(Number(amount), { currencyMode, currencyRate: Number(currencyRate), currencyRateUpdatedAt: currencyRateDate }, t)}
              </p>
            )}
          </div>
        </>
      )}

      <div className="settings-field">
        <label htmlFor="settings-month-num">{t.currentMonthNumberLabel}</label>
        <input
          id="settings-month-num"
          className="settings-input"
          disabled={!canEdit}
          type="number"
          min="1"
          max={state.members.length}
          inputMode="numeric"
          value={monthNum}
          aria-invalid={Boolean(errors.monthNum)}
          aria-describedby={errors.monthNum ? "settings-month-num-error" : undefined}
          onChange={(e) => {
            markDirty();
            setMonthNum(e.target.value);
          }}
        />
        {errors.monthNum && (
          <p className="field-error" id="settings-month-num-error">{errors.monthNum}</p>
        )}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-month-label">{t.currentMonthNameLabel}</label>
        <select
          id="settings-month-label"
          className="settings-input"
          disabled={!canEdit}
          value={monthLabel}
          aria-invalid={Boolean(errors.monthLabel)}
          aria-describedby={errors.monthLabel ? "settings-month-label-error" : undefined}
          onChange={(e) => {
            markDirty();
            setMonthLabel(e.target.value);
          }}
        >
          {ARABIC_MONTHS.map((monthName) => (
            <option key={monthName} value={monthName}>
              {monthLabelForLang(monthName, lang)}
            </option>
          ))}
        </select>
        {errors.monthLabel && (
          <p className="field-error" id="settings-month-label-error">{errors.monthLabel}</p>
        )}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-due-mode">{t.dueDateLabel}</label>
        <select
          id="settings-due-mode"
          className="settings-input"
          disabled={!canEdit}
          value={dueMode}
          onChange={(e) => {
            markDirty();
            setDueMode(e.target.value);
          }}
        >
          <option value="none">{t.dueModeNone}</option>
          <option value="fixed">{t.dueModeFixed}</option>
          <option value="date">{t.dueModeDate}</option>
        </select>
      </div>

      {dueMode === "fixed" && (
        <div className="settings-field">
          <label htmlFor="settings-due-day">{t.dueModeFixed}</label>
          <select
            id="settings-due-day"
            className="settings-input"
            disabled={!canEdit}
            value={dueDay}
            aria-invalid={Boolean(errors.dueDay)}
            aria-describedby={errors.dueDay ? "settings-due-day-error" : undefined}
            onChange={(e) => {
              markDirty();
              setDueDay(e.target.value);
            }}
          >
            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
              <option key={day} value={day}>
                {fill(t.dayOption, { day })}
              </option>
            ))}
          </select>
          {errors.dueDay && (
            <p className="field-error" id="settings-due-day-error">{errors.dueDay}</p>
          )}
        </div>
      )}

      {dueMode === "date" && (
        <div className="settings-field">
          <label htmlFor="settings-due-date">{t.dueModeDate}</label>
          <input
            id="settings-due-date"
            className="settings-input"
            disabled={!canEdit}
            type="date"
            value={dueDate}
            aria-invalid={Boolean(errors.dueDate)}
            aria-describedby={errors.dueDate ? "settings-due-date-error" : undefined}
            onChange={(e) => {
              markDirty();
              setDueDate(e.target.value);
            }}
          />
          {errors.dueDate && (
            <p className="field-error" id="settings-due-date-error">{errors.dueDate}</p>
          )}
        </div>
      )}

      <div className="settings-field">
        <label htmlFor="settings-late-enabled">{t.lateFeeTitle}</label>
        <label className="settings-check-label">
          <input
            id="settings-late-enabled"
            type="checkbox"
            disabled={!canEdit || !isOwner}
            checked={lateEnabled}
            onChange={(e) => { markDirty(); setLateEnabled(e.target.checked); }}
          />
          {" "}{t.lateFeeEnable}
        </label>
      </div>

      <div className="settings-field">
        <label htmlFor="settings-late-amount">{t.lateFeeAmountBase} ({unitForMode(currencyMode, t)})</label>
        <input
          id="settings-late-amount"
          className="settings-input"
          disabled={!canEdit || !isOwner}
          type="number"
          min="0"
          inputMode="numeric"
          value={lateAmount}
          aria-invalid={Boolean(errors.lateAmount)}
          onChange={(e) => { markDirty(); setLateAmount(e.target.value); }}
        />
        {errors.lateAmount && <p className="field-error">{errors.lateAmount}</p>}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-late-grace">{t.lateFeeGraceDays}</label>
        <input
          id="settings-late-grace"
          className="settings-input"
          disabled={!canEdit || !isOwner}
          type="number"
          min="0"
          max="365"
          inputMode="numeric"
          value={lateGrace}
          aria-invalid={Boolean(errors.lateGrace)}
          onChange={(e) => { markDirty(); setLateGrace(e.target.value); }}
        />
        {errors.lateGrace && <p className="field-error">{errors.lateGrace}</p>}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-auto-advance">{t.autoAdvanceTitle}</label>
        <label className="settings-check-label">
          <input
            id="settings-auto-advance"
            type="checkbox"
            disabled={!canEdit || !isOwner}
            checked={autoAdvanceOn}
            onChange={(e) => { markDirty(); setAutoAdvanceOn(e.target.checked); }}
          />
          {" "}{t.autoAdvanceEnable}
        </label>
      </div>
      {/* Stage 28: Ramadan/Eid season mode. */}
      <div className="settings-field">
        <label htmlFor="settings-season-mode">{t.seasonTitle}</label>
        <select
          id="settings-season-mode"
          className="settings-input"
          disabled={!canEdit || !isOwner}
          value={seasonMode}
          onChange={(e) => { markDirty(); setSeasonMode(e.target.value); }}
        >
          <option value="none">{t.seasonNone}</option>
          <option value="ramadan">{t.seasonRamadan}</option>
          <option value="eid">{t.seasonEid}</option>
        </select>
      </div>
      {seasonMode !== "none" && (
        <div className="settings-field">
          <label htmlFor="settings-season-defer-days">{t.seasonDeferDays}</label>
          <input
            id="settings-season-defer-days"
            className="settings-input"
            type="number"
            min="0"
            max="30"
            inputMode="numeric"
            value={seasonDeferDays}
            aria-invalid={Boolean(seasonMode !== "none" && (Number(seasonDeferDays) < 0 || Number(seasonDeferDays) > 30))}
            onChange={(e) => { markDirty(); setSeasonDeferDays(e.target.value); }}
          />
          <p className="small-muted">{t.seasonDeferDaysDesc}</p>
          {errors.seasonDeferDays && <p className="field-error">{errors.seasonDeferDays}</p>}
        </div>
      )}
      {errors.seasonMode && <p className="field-error">{errors.seasonMode}</p>}

      <button type="submit" className="primary-btn settings-save-btn" disabled={saving || !canEdit}>
        {t.saveData}
      </button>
    </form>
  );
}

// Section 3: one editable row per member. Renaming saves on blur/Enter.
function MemberSettingsRow({ member, index, count, onRename, onMove, onDeleteRequest, onPhone, onQr, onShare, canShare = false, canEdit, onGuarantor, canGuarantor = false, t }) {
  const [value, setValue] = useState(member.name);
  const [phoneValue, setPhoneValue] = useState(member.phone || "");
  const [guarantorName, setGuarantorName] = useState(normalizeGuarantor(member)?.name || "");
  const [guarantorPhone, setGuarantorPhone] = useState(normalizeGuarantor(member)?.phone || "");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [phoneDirty, setPhoneDirty] = useState(false);
  const [guarantorDirty, setGuarantorDirty] = useState(false);

  const [prevName, setPrevName] = useState(member.name);
  if (member.name !== prevName) {
    setPrevName(member.name);
    if (!dirty) setValue(member.name);
  }
  const [prevPhone, setPrevPhone] = useState(member.phone || "");
  if ((member.phone || "") !== prevPhone) {
    setPrevPhone(member.phone || "");
    if (!phoneDirty) setPhoneValue(member.phone || "");
  }
  const storedGuarantor = normalizeGuarantor(member);
  const [prevGuarantor, setPrevGuarantor] = useState(`${storedGuarantor?.name || ""}|${storedGuarantor?.phone || ""}`);
  const guarantorSnapshot = `${storedGuarantor?.name || ""}|${storedGuarantor?.phone || ""}`;
  if (guarantorSnapshot !== prevGuarantor) {
    setPrevGuarantor(guarantorSnapshot);
    if (!guarantorDirty) {
      setGuarantorName(storedGuarantor?.name || "");
      setGuarantorPhone(storedGuarantor?.phone || "");
    }
  }

  async function saveName() {
    if (!canEdit) {
      setDirty(false);
      setValue(member.name);
      return;
    }
    const clean = value.trim();
    if (!clean || clean === member.name) {
      setDirty(false);
      setValue(member.name);
      return;
    }
    setBusy(true);
    const ok = await onRename(member.id, clean);
    setBusy(false);
    setDirty(false);
    if (!ok) setValue(member.name);
  }

  async function savePhone() {
    if (!canEdit) {
      setPhoneDirty(false);
      setPhoneValue(member.phone || "");
      return;
    }
    const clean = phoneValue.trim();
    if (clean === (member.phone || "")) {
      setPhoneDirty(false);
      setPhoneValue(member.phone || "");
      return;
    }
    setBusy(true);
    const ok = await onPhone(member.id, clean);
    setBusy(false);
    setPhoneDirty(false);
    if (!ok) setPhoneValue(member.phone || "");
  }

  async function saveGuarantor() {
    if (!canGuarantor || !onGuarantor) {
      setGuarantorDirty(false);
      setGuarantorName(storedGuarantor?.name || "");
      setGuarantorPhone(storedGuarantor?.phone || "");
      return;
    }
    const clean = { name: guarantorName.trim(), phone: guarantorPhone.trim() };
    if (clean.name === (storedGuarantor?.name || "") && clean.phone === (storedGuarantor?.phone || "")) {
      setGuarantorDirty(false);
      return;
    }
    setBusy(true);
    const ok = await onGuarantor(member.id, clean);
    setBusy(false);
    setGuarantorDirty(false);
    if (!ok) {
      setGuarantorName(storedGuarantor?.name || "");
      setGuarantorPhone(storedGuarantor?.phone || "");
    }
  }

  async function move(direction) {
    if (!canEdit) return;
    setBusy(true);
    await onMove(member.id, direction);
    setBusy(false);
  }

  return (
    <div className="member-setting-row">
      <span className="turn-num">{index + 1}</span>
      <input
        className="member-name-input"
        type="text"
        value={value}
        disabled={busy || !canEdit}
        aria-label={fill(t.editNameAria, { name: member.name })}
        onChange={(e) => {
          setDirty(true);
          setValue(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={saveName}
      />
      <button
        type="button"
        className="arrow-btn"
        aria-label={fill(t.moveEarlierAria, { name: member.name })}
        disabled={index === 0 || busy || !canEdit}
        onClick={() => move("up")}
      >
        <ArrowUpIcon />
      </button>
      <button
        type="button"
        className="arrow-btn"
        aria-label={fill(t.moveLaterAria, { name: member.name })}
        disabled={index === count - 1 || busy || !canEdit}
        onClick={() => move("down")}
      >
        <ArrowDownIcon />
      </button>
      <button
        type="button"
        className="qr-btn"
        aria-label={fill(t.qrAria, { name: member.name })}
        onClick={() => onQr(member)}
      >
        {t.qrButton}
      </button>
      <button
        type="button"
        className="delete-icon-btn"
        aria-label={fill(t.deleteMemberAria, { name: member.name })}
        disabled={count <= 2 || !canEdit}
        onClick={() => onDeleteRequest(member)}
      >
        <TrashIcon />
      </button>
      <select
        className="settings-input member-share-select"
        value={String(memberShare(member))}
        disabled={busy || !canShare}
        aria-label={`${t.shareLabel}: ${member.name}`}
        onChange={async (e) => {
          if (!canShare || !onShare) return;
          setBusy(true);
          await onShare(member.id, Number(e.target.value));
          setBusy(false);
        }}
      >
        <option value="1">{t.shareFull}</option>
        <option value="0.5">{t.shareHalf}</option>
      </select>
      <input
        className="member-phone-input"
        type="tel"
        dir="ltr"
        value={phoneValue}
        disabled={busy || !canEdit}
        placeholder={t.phoneLabel}
        aria-label={fill(t.phoneAria, { name: member.name })}
        onChange={(e) => {
          setPhoneDirty(true);
          setPhoneValue(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={savePhone}
      />
      {canGuarantor && (
        <>
          <input
            className="member-phone-input"
            type="text"
            value={guarantorName}
            disabled={busy}
            placeholder={t.guarantorNameLabel}
            aria-label={`${t.guarantorNameLabel}: ${member.name}`}
            onChange={(e) => { setGuarantorDirty(true); setGuarantorName(e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            onBlur={saveGuarantor}
          />
          <input
            className="member-phone-input"
            type="tel"
            dir="ltr"
            value={guarantorPhone}
            disabled={busy}
            placeholder={t.guarantorPhoneLabel}
            aria-label={`${t.guarantorPhoneLabel}: ${member.name}`}
            onChange={(e) => { setGuarantorDirty(true); setGuarantorPhone(e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
            onBlur={saveGuarantor}
          />
        </>
      )}
    </div>
  );
}

// Signed-in owner only: list MY ledgers (ownerUid == my uid), switch
// between them, create a new one (free plan: one ledger), and delete a
// non-current one after typing its name exactly. Listing can fail
// (rules not published yet) — that shows an error state.
function LedgersSection({ ledgerId, userUid, lang, t, showToast, onCreateLedger, onDeleteLedger, currentPlan, currentPlanExpiresAt, currentMembersCount, onRequestUpgrade }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const sectionRef = useRef(null);
  const [ledgers, setLedgers] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  // The members-count input is deliberately uncontrolled: the DOM field
  // is the single source of truth, read synchronously at submit time.
  // No React state mirrors it, so display and submitted value cannot
  // diverge (composition/autofill/fast-typing safe).
  const countInputRef = useRef(null);
  const [firstMonth, setFirstMonth] = useState(ARABIC_MONTHS[0]);
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      setLedgers(await listMyLedgers(userUid));
      setLoadFailed(false);
    } catch {
      setLedgers([]);
      setLoadFailed(true);
    }
  }, [userUid]);

  const atFreeLimit = Boolean(
    ledgers && ledgers.length >= 1 && !ledgers.some((entry) => isPlanActive(entry)),
  );
  const canUseCreate = Boolean(userUid) && !atFreeLimit;

  useEffect(() => {
    let cancelled = false;
    listMyLedgers(userUid)
      .then((items) => {
        if (!cancelled) {
          setLedgers(items);
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLedgers([]);
          setLoadFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userUid]);

  useEffect(() => {
    if (params.get("section") === "ledgers" && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [params]);

  async function submitCreate(e) {
    e.preventDefault();
    // Capture the visible count value first, before any guard or state
    // change can reset/re-render the field.
    const domCount = countInputRef.current?.value ?? "";
    if (!userUid || creating) return;
    if (atFreeLimit) {
      showToast(t.freeLimitMessage);
      return;
    }
    const cleanName = name.trim();
    if (!cleanName) {
      showToast(t.errLedgerName);
      return;
    }
    const amountValue = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(amountValue) || amountValue < 1) {
      showToast(t.errAmount);
      return;
    }
    const countValue = parseLedgerMembersCount(domCount);
    if (countValue === null) {
      showToast(t.errMembersCount);
      return;
    }
    if (!ARABIC_MONTHS.includes(firstMonth)) {
      showToast(t.errMonthName);
      return;
    }
    setCreating(true);
    const id = await onCreateLedger({
      name: cleanName,
      monthlyAmount: amountValue,
      membersCount: countValue,
      firstMonthLabel: firstMonth,
    });
    setCreating(false);
    if (id) navigate(withLedgerParam("/", id));
  }

  function requestDelete(entry) {
    setTyped("");
    setToDelete(entry);
  }

  async function confirmDelete() {
    if (!toDelete || deleting || !userUid) return;
    if (toDelete.id === ledgerId) return;
    if (typed !== toDelete.name) return;
    setDeleting(true);
    const ok = await onDeleteLedger(toDelete.id);
    setDeleting(false);
    if (ok) {
      setToDelete(null);
      setTyped("");
      load();
    }
  }

  const currentPlanEntry = { plan: currentPlan, planExpiresAt: currentPlanExpiresAt };
  const isProPlan =
    isPlanActive(currentPlanEntry) || Boolean(ledgers?.some((entry) => isPlanActive(entry)));
  const hasExpiredPro =
    !isProPlan &&
    (isPlanExpired(currentPlanEntry) ||
      Boolean(ledgers?.some((entry) => isPlanExpired(entry))));
  const activePlanExpiresAt = isPlanActive(currentPlanEntry)
    ? currentPlanExpiresAt
    : ledgers?.find((entry) => isPlanActive(entry))?.planExpiresAt ?? null;
  const activeExpiryText =
    isProPlan && activePlanExpiresAt
      ? fill(t.planExpiresOn, {
          date: new Date(activePlanExpiresAt).toLocaleDateString(
            lang === "en" ? "en-US" : "ar-EG-u-nu-latn",
            { day: "numeric", month: "short", year: "numeric" },
          ),
        })
      : null;

  return (
    <section className="card settings-card settings-area-ledgers" id="my-ledgers" ref={sectionRef}>
      <h3 className="settings-section-title">{t.myLedgersTitle}</h3>

      <div className="plan-card" role="status">
        <span className="plan-card-label">{t.currentPlanLabel}</span>
        <span className={"chip plan-badge " + (isProPlan ? "chip-paid" : "chip-unpaid")}>
          {isProPlan ? t.planPro : t.planFree}
        </span>
        {!isProPlan && ledgers !== null && (
          <>
            <span className="small-muted">{fill(t.planLimitsLedgers, { count: ledgers.length })}</span>
            <span className="small-muted">
              {fill(t.planLimitsMembers, { count: currentMembersCount ?? 0 })}
            </span>
            {onRequestUpgrade && !hasExpiredPro && (
              <button
                type="button"
                className="primary-btn plan-request-btn"
                onClick={() => onRequestUpgrade("annual")}
              >
                {t.requestUpgrade}
              </button>
            )}
          </>
        )}
        {isProPlan && (
          <>
            <span className="small-muted">{t.planUnlimited}</span>
            {activeExpiryText && <span className="small-muted">{activeExpiryText}</span>}
          </>
        )}
        {hasExpiredPro && (
          <div className="plan-renewal-banner" role="status">
            <span>{t.planExpiredBanner}</span>
            {onRequestUpgrade && (
              <button
                type="button"
                className="primary-btn plan-request-btn"
                onClick={() => onRequestUpgrade("annual")}
              >
                {t.requestUpgrade}
              </button>
            )}
          </div>
        )}
      </div>

      {ledgers === null ? (
        <p className="empty-text">{t.ledgersLoading}</p>
      ) : loadFailed ? (
        <div className="ledger-list-error">
          <p className="empty-text">{t.ledgersLoadError}</p>
          <button type="button" className="ghost-btn" onClick={load}>
            {t.tryAgain}
          </button>
        </div>
      ) : ledgers.length === 0 ? (
        <p className="empty-text">{t.ledgersEmpty}</p>
      ) : (
        <div className="ledgers-list">
          {ledgers.map((entry) => {
            const isCurrent = entry.id === ledgerId;
            return (
              <div key={entry.id} className={"ledger-row" + (isCurrent ? " ledger-row-current-row" : "")}>
                <div className="ledger-row-info">
                  <span className="ledger-row-name">{entry.name}</span>
                  <span className="small-muted">
                    {countWords(lang, t, entry.membersCount, "member")} ·{" "}
                    {entry.currentMonthLabel
                      ? fill(t.monthAndLabel, {
                          month: entry.currentMonth,
                          label: monthLabelForLang(entry.currentMonthLabel, lang),
                        })
                      : fill(t.monthOf, { n: entry.currentMonth })}
                  </span>
                </div>
                {isCurrent ? (
                  <span className="chip chip-paid ledger-current-badge">{t.currentLedgerBadge}</span>
                ) : (
                  <span className="ledger-row-actions">
                    <button
                      type="button"
                      className="ghost-btn ledger-open-btn"
                      onClick={() => navigate(withLedgerParam("/", entry.id))}
                    >
                      {t.switchLedgerButton}
                    </button>
                    <button
                      type="button"
                      className="danger-outline-btn ledger-delete-btn"
                      onClick={() => requestDelete(entry)}
                    >
                      {t.deleteAction}
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {atFreeLimit && (
        <div className="free-limit-card" role="status">
          <p className="empty-text">{t.freeLimitMessage}</p>
          <button
            type="button"
            className="primary-btn"
            disabled={!onRequestUpgrade}
            onClick={() => onRequestUpgrade?.("annual")}
          >
            {t.requestUpgrade}
          </button>
        </div>
      )}

      <h4 className="ledger-create-title">{t.createLedgerTitle}</h4>
      <form onSubmit={submitCreate} noValidate>
        <div className="settings-field">
          <label htmlFor="new-ledger-name">{t.ledgerNameLabel}</label>
          <input
            id="new-ledger-name"
            className="settings-input"
            type="text"
            value={name}
            disabled={!canUseCreate || creating}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="settings-field">
          <label htmlFor="new-ledger-amount">{t.monthlyAmountLabel}</label>
          <input
            id="new-ledger-amount"
            className="settings-input"
            type="number"
            min="1"
            inputMode="numeric"
            value={amount}
            disabled={!canUseCreate || creating}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="settings-field">
          <label htmlFor="new-ledger-count">{t.membersCountLabel}</label>
          <input
            id="new-ledger-count"
            name="membersCount"
            ref={countInputRef}
            className="settings-input"
            type="number"
            min="2"
            max="30"
            inputMode="numeric"
            defaultValue=""
            disabled={!canUseCreate || creating}
          />
        </div>
        <div className="settings-field">
          <label htmlFor="new-ledger-month">{t.firstMonthLabel}</label>
          <select
            id="new-ledger-month"
            className="settings-input"
            value={firstMonth}
            disabled={!canUseCreate || creating}
            onChange={(e) => setFirstMonth(e.target.value)}
          >
            {ARABIC_MONTHS.map((monthName) => (
              <option key={monthName} value={monthName}>
                {monthLabelForLang(monthName, lang)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary-btn settings-save-btn" disabled={!canUseCreate || creating}>
          {t.createLedgerButton}
        </button>
      </form>

      {toDelete && (
        <Modal
          title={fill(t.deleteLedgerTitle, { name: toDelete.name })}
          onClose={() => {
            setToDelete(null);
            setTyped("");
          }}
          onConfirm={confirmDelete}
          confirmLabel={t.deleteLedgerButton}
          confirmVariant="danger"
          busy={deleting}
          confirmDisabled={typed !== toDelete.name}
          t={t}
        >
          <p className="modal-text">{t.deleteLedgerText}</p>
          <div className="settings-field" style={{ marginBottom: 0 }}>
            <label htmlFor="delete-ledger-type">{fill(t.deleteLedgerTypeLabel, { name: toDelete.name })}</label>
            <input
              id="delete-ledger-type"
              className="settings-input"
              type="text"
              value={typed}
              disabled={deleting}
              autoFocus
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        </Modal>
      )}
    </section>
  );
}

function EmergencySettingsSection({ state, onSave, lang, t }) {
  const fund = emergencyFund(state);
  const [enabled, setEnabled] = useState(fund.enabled);
  const [perMember, setPerMember] = useState(String(fund.monthlyPerMember || 0));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameById = new Map(state.members.map((m) => [m.id, m.name]));

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const value = Number(perMember);
    if (perMember.trim() === "" || !Number.isFinite(value) || value < 0 || (enabled && value < 1)) {
      setError(t.errAmount);
      return;
    }
    setBusy(true);
    const ok = await onSave(enabled, value);
    setBusy(false);
    if (ok) setError("");
  }

  return (
    <section className="card settings-card">
      <h3 className="settings-section-title">{t.emergencyTitle}</h3>
      <form onSubmit={submit} noValidate>
        <div className="settings-field">
          <label className="settings-check-label">
            <input type="checkbox" checked={enabled} disabled={busy} onChange={(e) => { setEnabled(e.target.checked); setError(""); }} />
            {" "}{t.emergencyEnable}
          </label>
        </div>
        <div className="settings-field">
          <label htmlFor="emergency-per-member">{t.emergencyMonthlyBase} ({unitForMode(currencyConfigFor(state).mode, t)})</label>
          <input
            id="emergency-per-member"
            className="settings-input"
            type="number"
            min="0"
            inputMode="numeric"
            value={perMember}
            disabled={busy}
            aria-invalid={Boolean(error)}
            onChange={(e) => { setPerMember(e.target.value); setError(""); }}
          />
          {error && <p className="field-error">{error}</p>}
        </div>
        <LeaderRow label={t.emergencyBalance} value={formatDual(fund.balance, state, t)} />
        <LeaderRow label={t.emergencyCollectedThisMonth} value={formatDual(emergencyCollectedThisMonth(state), state, t)} />
        <button type="submit" className="primary-btn" disabled={busy}>{t.saveData}</button>
      </form>
      {fund.entries.length > 0 && (
        <div className="audit-log-list" style={{ marginTop: 12 }}>
          {[...fund.entries].reverse().slice(0, 10).map((entry) => (
            <div key={entry.id} className="audit-log-row">
              <span className="audit-log-text">
                {entry.type === "in" ? t.emergencyTypeIn : t.emergencyTypeOut} · {nameById.get(entry.memberId) || entry.memberId} · {formatDual(entry.amount, state, t)}{entry.note ? ` · ${entry.note}` : ""}
              </span>
              <span className="audit-log-date">{new Date(entry.at).toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn")}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function AnnouncementSettingsSection({ state, onSave, t }) {
  const [value, setValue] = useState(typeof state.announcement === "string" ? state.announcement : "");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [prevAnnouncement, setPrevAnnouncement] = useState(typeof state.announcement === "string" ? state.announcement : "");
  const currentAnnouncement = typeof state.announcement === "string" ? state.announcement : "";
  if (currentAnnouncement !== prevAnnouncement) {
    setPrevAnnouncement(currentAnnouncement);
    if (!dirty) setValue(currentAnnouncement);
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await onSave(value);
    setBusy(false);
    if (ok) setDirty(false);
  }

  return (
    <section className="card settings-card settings-area-announcement">
      <h3 className="settings-section-title">{t.announcementTitle}</h3>
      <form onSubmit={submit}>
        <div className="settings-field">
          <label htmlFor="announcement-text">{t.announcementLabel}</label>
          <textarea
            id="announcement-text"
            className="settings-input announcement-input"
            rows="3"
            maxLength="1000"
            placeholder={t.announcementPlaceholder}
            value={value}
            disabled={busy}
            onChange={(e) => { setDirty(true); setValue(e.target.value); }}
          />
        </div>
        <button type="submit" className="primary-btn settings-save-btn" disabled={busy}>
          {t.saveData}
        </button>
      </form>
    </section>
  );
}

function CoManagersSection({ state, onSave, t }) {
  const emails = normalizeCoManagerEmails(state.coManagerEmails);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e) {
    e.preventDefault();
    const email = draft.trim().toLowerCase();
    if (!email.includes("@")) {
      setError(t.errCoManagerEmail);
      return;
    }
    setBusy(true);
    const ok = await onSave([...emails, email]);
    setBusy(false);
    if (ok) { setDraft(""); setError(""); }
    else setError(t.errCoManagerEmail);
  }

  async function remove(email) {
    if (busy) return;
    setBusy(true);
    await onSave(emails.filter((e) => e !== email));
    setBusy(false);
  }

  return (
    <section className="card settings-card settings-area-comanagers">
      <h3 className="settings-section-title">{t.coManagerTitle}</h3>
      <p className="small-muted">{t.coManagerNote}</p>
      {emails.length === 0 ? (
        <p className="empty-text">{t.coManagerEmpty}</p>
      ) : (
        <div className="comanager-list">
          {emails.map((email) => (
            <div key={email} className="comanager-row">
              <span dir="ltr" className="comanager-email">{email}</span>
              <button
                type="button"
                className="danger-outline-btn comanager-remove-btn"
                aria-label={fill(t.coManagerRemoveAria, { email })}
                disabled={busy}
                onClick={() => remove(email)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={add} noValidate>
        <div className="settings-field">
          <label htmlFor="comanager-email">{t.coManagerLabel}</label>
          <input
            id="comanager-email"
            className="settings-input"
            type="email"
            dir="ltr"
            value={draft}
            disabled={busy}
            aria-invalid={Boolean(error)}
            onChange={(e) => { setDraft(e.target.value); setError(""); }}
          />
          {error && <p className="field-error">{error}</p>}
        </div>
        <button type="submit" className="primary-btn settings-save-btn" disabled={busy}>
          {t.coManagerAdd}
        </button>
      </form>
    </section>
  );
}

function PinSettingsSection({ uid, t, showToast }) {
  const [has, setHas] = useState(() => hasPin(uid));
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!uid) return null;

  async function savePin() {
    if (busy) return;
    setError("");
    if (has && !isValidPin(currentPin)) { setError(t.pinInvalid); return; }
    if (!isValidPin(newPin)) { setError(t.pinInvalid); return; }
    setBusy(true);
    if (has) {
      const ok = await verifyPin(uid, currentPin);
      if (!ok) { setBusy(false); setError(t.pinWrong); return; }
    }
    const ok = await setPin(uid, newPin);
    setBusy(false);
    if (ok) {
      markPinUnlocked(uid);
      setHas(true);
      setCurrentPin("");
      setNewPin("");
      showToast(t.pinSaved);
    } else {
      setError(t.pinInvalid);
    }
  }

  async function removePin() {
    if (busy) return;
    setError("");
    if (!isValidPin(currentPin)) { setError(t.pinInvalid); return; }
    setBusy(true);
    const ok = await verifyPin(uid, currentPin);
    setBusy(false);
    if (!ok) { setError(t.pinWrong); return; }
    clearPin(uid);
    setHas(false);
    setCurrentPin("");
    setNewPin("");
    showToast(t.pinRemoved);
  }

  return (
    <section className="card settings-card pin-settings-section">
      <h3 className="settings-section-title">{t.pinTitle}</h3>
      <p className="small-muted">{t.pinLocalNote}</p>
      {has && (
        <div className="settings-field">
          <label htmlFor="pin-current">{t.pinCurrent}</label>
          <input id="pin-current" className="settings-input" type="password" inputMode="numeric" maxLength="4" value={currentPin} disabled={busy} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))} />
        </div>
      )}
      <div className="settings-field">
        <label htmlFor="pin-new">{has ? t.pinNew : t.pinEnter}</label>
        <input id="pin-new" className="settings-input" type="password" inputMode="numeric" maxLength="4" value={newPin} disabled={busy} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))} />
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="auto-advance-actions">
        <button type="button" className="primary-btn" disabled={busy} onClick={savePin}>
          {has ? t.pinChange : t.pinSet}
        </button>
        {has && (
          <button type="button" className="danger-outline-btn" disabled={busy} onClick={removePin}>
            {t.pinRemove}
          </button>
        )}
      </div>
    </section>
  );
}

function AutoBackupsSection({ ledgerId, lang, t, showToast, onRestoreAutoBackup }) {
  const [items, setItems] = useState(() => listAutoBackups(ledgerId));
  const [skipped] = useState(() => autoBackupSkippedAt(ledgerId));
  const [toRestore, setToRestore] = useState(null);
  const [busy, setBusy] = useState(false);

  async function confirmRestore() {
    if (!toRestore || busy) return;
    setBusy(true);
    const ok = await onRestoreAutoBackup(toRestore);
    setBusy(false);
    if (ok) {
      setToRestore(null);
      setItems(listAutoBackups(ledgerId));
      showToast(t.autoBackupRestored);
    }
  }

  return (
    <section className="card settings-card auto-backup-section">
      <h3 className="settings-section-title">{t.autoBackupTitle}</h3>
      {skipped && <p className="field-error" role="status">{t.autoBackupSkipped}</p>}
      {items.length === 0 ? (
        <p className="empty-text">{t.autoBackupEmpty}</p>
      ) : (
        <div className="auto-backup-list">
          {items.map((item, i) => (
            <div key={`${item.at}-${i}`} className="auto-backup-row">
              <span>{new Date(item.at).toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn")}</span>
              <span className="small-muted">{Math.max(1, Math.round((item.size || 0) / 1024))} KB</span>
              <button type="button" className="ghost-btn" onClick={() => setToRestore(item)}>
                {t.autoBackupRestore}
              </button>
            </div>
          ))}
        </div>
      )}
      {toRestore && (
        <Modal title={t.autoBackupTitle} onClose={() => setToRestore(null)} onConfirm={confirmRestore} confirmLabel={t.autoBackupRestore} busy={busy} t={t}>
          <p className="modal-text">{t.autoBackupConfirm}</p>
        </Modal>
      )}
    </section>
  );
}

function Settings({
  state,
  isOwner,
  isCoManager,
  userUid,
  canEdit,
  online,
  fromCache,
  authReady,
  headerProps,
  onSignIn,
  showToast,
  onUpdateSettings,
  onRenameMember,
  onMoveMember,
  onDeleteMember,
  onSetPaid,
  onRecordPayment,
  onUpdatePhone,
  onAdvanceMonth,
  onResetLedger,
  onCreateLedger,
  onDeleteLedger,
  onRequestUpgrade,
  onSetAnnouncement,
  onSetCoManagers,
  onUpdateShare,
  onUpdateGuarantor,
  onSetEmergencySettings,
  onRestoreAutoBackup,
  userEmail,
  ledgerId,
  themePreference,
  onThemePreferenceChange,
  lang,
  t,
  onLangChange,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [memberToDelete, setMemberToDelete] = useState(null);
  const [showAdvance, setShowAdvance] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [resetLabel, setResetLabel] = useState(state.currentMonthLabel || ARABIC_MONTHS[0]);
  const [modalBusy, setModalBusy] = useState(false);
  const [payingMember, setPayingMember] = useState(null);
  const [qrMember, setQrMember] = useState(null);
  const { savings, saveSavings, clearSavings } = useSavingsGoal(userUid || "");
  const savingsDraft = savings || { name: "", target: 0, saved: 0, monthly: 0 };

  const month = state.currentMonth;
  const isLastMonth = month >= state.members.length;
  const currentReceiver = state.members[month - 1];
  const nextLabel = getNextMonthLabel(state.currentMonthLabel);
  const nextReceiver = state.members[month];

  if (!authReady) {
    return (
      <div className="page page-settings page-enter" key={location.pathname}>
        <Header state={state} {...headerProps} />
        <OfflineBanner online={online} fromCache={fromCache} t={t} />
        <div className="loading-wrap" aria-busy="true">
          <div className="spinner" aria-hidden="true" />
          <p className="loading-text">{t.loadingLedger}</p>
        </div>
        <ThemeSettingsSection
          themePreference={themePreference}
          onThemePreferenceChange={onThemePreferenceChange}
          t={t}
        />
        <LanguageSettingsSection lang={lang} onLangChange={onLangChange} t={t} />
      </div>
    );
  }

  if (!isOwner && !isCoManager) {
    return (
      <div className="page page-settings page-enter" key={location.pathname}>
        <Header state={state} {...headerProps} />
        <OfflineBanner online={online} fromCache={fromCache} t={t} />
        <h2 className="settings-title">{t.managerSettings}</h2>
        <ThemeSettingsSection
          themePreference={themePreference}
          onThemePreferenceChange={onThemePreferenceChange}
          t={t}
        />
        <LanguageSettingsSection lang={lang} onLangChange={onLangChange} t={t} />
        <section className="card settings-gate">
          <p className="settings-gate-text">{userUid ? t.ownerOnlyText : t.managerOnlyText}</p>
          {!userUid && (
            <button type="button" className="primary-btn settings-gate-btn" onClick={onSignIn}>
              {t.signIn}
            </button>
          )}
          <Link className="settings-home-link" to={withLedgerParam("/", ledgerId)}>
            {t.backToHome}
          </Link>
        </section>
        {userUid && (
          <LedgersSection
            ledgerId={ledgerId}
            userUid={userUid}
            lang={lang}
            t={t}
            showToast={showToast}
            onCreateLedger={onCreateLedger}
            onDeleteLedger={onDeleteLedger}
            currentPlan={state.plan}
            currentPlanExpiresAt={state.planExpiresAt}
            currentMembersCount={state.members.length}
            onRequestUpgrade={onRequestUpgrade}
          />
        )}
        {userUid && <PinSettingsSection uid={userUid} t={t} showToast={showToast} />}
        {userEmail === MANAGER_EMAIL && (
          <Link className="settings-home-link admin-settings-link" to="/admin">
            {t.adminTitle}
          </Link>
        )}
      </div>
    );
  }

  // Fully paid rows undo (clear the entry); everyone else opens the
  // payment modal so a partial amount can be recorded.
  async function togglePaid(member) {
    if (!canEdit) return;
    if (isPaid(state, member.id, month)) {
      await onSetPaid(member.id, false);
    } else {
      setPayingMember(member);
    }
  }

  async function confirmDelete() {
    if (!memberToDelete || modalBusy || !canEdit) return;
    const target = memberToDelete;
    setModalBusy(true);
    const ok = await onDeleteMember(target.id);
    setModalBusy(false);
    setMemberToDelete(null);
    if (ok) showToast(fill(t.deletedMember, { name: target.name }));
  }

  async function confirmAdvance() {
    if (modalBusy || !canEdit) return;
    setModalBusy(true);
    const result = await onAdvanceMonth();
    setModalBusy(false);
    if (result) {
      setShowAdvance(false);
      showToast(
        fill(t.advanceStarted, {
          label: monthLabelForLang(result.currentMonthLabel, lang),
        }),
      );
      navigate(withLedgerParam("/", ledgerId));
    }
  }

  function openReset() {
    setResetLabel(state.currentMonthLabel || ARABIC_MONTHS[0]);
    setShowReset(true);
  }

  async function confirmReset() {
    if (modalBusy || !canEdit) return;
    setModalBusy(true);
    const ok = await onResetLedger(resetLabel);
    setModalBusy(false);
    if (ok) {
      setShowReset(false);
      showToast(t.resetDone);
      navigate(withLedgerParam("/", ledgerId));
    }
  }

  return (
    <div className="page page-settings">
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} t={t} />
      <h2 className="settings-title">{t.managerSettings}</h2>

      <ThemeSettingsSection
        themePreference={themePreference}
        onThemePreferenceChange={onThemePreferenceChange}
        t={t}
      />
      <LanguageSettingsSection lang={lang} onLangChange={onLangChange} t={t} />

      <div className="settings-grid">
        <LedgersSection
          ledgerId={ledgerId}
          userUid={userUid}
          lang={lang}
          t={t}
          showToast={showToast}
          onCreateLedger={onCreateLedger}
          onDeleteLedger={onDeleteLedger}
          currentPlan={state.plan}
          currentMembersCount={state.members.length}
          onRequestUpgrade={onRequestUpgrade}
        />

        {userEmail === MANAGER_EMAIL && (
          <Link className="settings-home-link admin-settings-link" to="/admin">
            {t.adminTitle}
          </Link>
        )}

        <section className="card settings-card settings-area-data">
          <h3 className="settings-section-title">{t.ledgerDetailsTitle}</h3>
          <SettingsDataForm state={state} onSave={onUpdateSettings} canEdit={canEdit} isOwner={isOwner} lang={lang} t={t} />
        </section>

        {/* Stage 28: Personal Savings Goal */}
        {userUid && (
          <section className="card settings-card settings-area-savings">
            <h3 className="settings-section-title">{t.savingsTitle}</h3>
            <div className="savings-settings-form">
              <div className="settings-field">
                <label htmlFor="savings-name">{t.savingsName}</label>
                <input
                  id="savings-name"
                  className="settings-input"
                  type="text"
                  value={savings?.name || ""}
                  onChange={(e) => saveSavings({ ...savingsDraft, name: e.target.value })}
                  placeholder={t.savingsName}
                />
              </div>
              <div className="settings-field">
                <label htmlFor="savings-target">{t.savingsTarget}</label>
                <input
                  id="savings-target"
                  className="settings-input"
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={savings?.target || ""}
                  onChange={(e) => saveSavings({ ...savingsDraft, target: Number(e.target.value) || 0 })}
                  placeholder={t.savingsTarget}
                />
              </div>
              <div className="settings-field">
                <label htmlFor="savings-saved">{t.savingsSaved}</label>
                <input
                  id="savings-saved"
                  className="settings-input"
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={savings?.saved || ""}
                  onChange={(e) => saveSavings({ ...savingsDraft, saved: Number(e.target.value) || 0 })}
                  placeholder={t.savingsSaved}
                />
              </div>
              <div className="settings-field">
                <label htmlFor="savings-monthly">{t.savingsMonthly}</label>
                <input
                  id="savings-monthly"
                  className="settings-input"
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={savings?.monthly || ""}
                  onChange={(e) => saveSavings({ ...savingsDraft, monthly: Number(e.target.value) || 0 })}
                  placeholder={t.savingsMonthly}
                />
              </div>
              {savings && (
                <button type="button" className="danger-outline-btn" onClick={() => clearSavings()}>
                  {t.savingsClear}
                </button>
              )}
            </div>
          </section>
        )}

        <section className="card settings-card settings-area-members">
          <h3 className="settings-section-title">{t.membersAndTurnsTitle}</h3>
          <div>
            {state.members.map((member, index) => (
              <MemberSettingsRow
                key={member.id}
                member={member}
                index={index}
                count={state.members.length}
                onRename={onRenameMember}
                onMove={onMoveMember}
                onDeleteRequest={setMemberToDelete}
                onPhone={onUpdatePhone}
                onQr={setQrMember}
                onShare={onUpdateShare}
                onGuarantor={onUpdateGuarantor}
                canGuarantor={isOwner && canEdit}
                canShare={isOwner && canEdit}
                canEdit={canEdit}
                t={t}
              />
            ))}
          </div>
          {state.members.length <= 2 && (
            <p className="settings-note">{t.minMembersNote}</p>
          )}
        </section>

        <section className="card settings-card settings-area-pay">
          <h3 className="settings-section-title">{t.thisMonthPaymentsTitle}</h3>
          <p className="small-muted" style={{ margin: "0 0 8px" }}>
            {fill(t.monthAndLabel, {
              month,
              label: monthLabelForLang(state.currentMonthLabel, lang),
            })}
          </p>
          <div>
            {state.members.map((member) => {
              const paid = isPaid(state, member.id, month);
              const partial = isPartialPaid(state, member.id, month);
              const partialRemaining = partial
                ? memberDueAmount(state, member, month) - memberPaidAmount(state, member.id, month)
                : 0;
              const statusText = paid
                ? t.statusPaid
                : partial
                  ? `${t.partialPaid} · ${formatDual(partialRemaining, state, t)}`
                  : t.statusPending;
              return (
                <div key={member.id} className="paid-setting-row">
                  <span className="paid-setting-name">{member.name}</span>
                  {partial && (
                    <span className="chip chip-partial status-partial">
                      {t.partialPaid} · {formatDual(partialRemaining, state, t)}
                    </span>
                  )}
                  {canEdit ? (
                    <button
                      type="button"
                      className={`pay-toggle-btn ${paid ? "toggle-paid" : partial ? "toggle-partial" : "toggle-unpaid"}`}
                      aria-pressed={paid}
                      aria-label={fill(t.togglePaymentAria, { name: member.name })}
                      onClick={() => togglePaid(member)}
                    >
                      {paid ? t.statusPaid : partial ? t.markPaidButton : t.statusPending}
                    </button>
                  ) : (
                    <span
                      className={
                        partial
                          ? "chip chip-partial history-status"
                          : paid
                            ? "chip chip-paid history-status"
                            : "chip chip-unpaid history-status"
                      }
                    >
                      {statusText}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="card settings-card settings-area-advance">
          <h3 className="settings-section-title">{t.nextMonthTitle}</h3>
          {isLastMonth ? (
            <p className="last-month-note">{t.lastMonthNote}</p>
          ) : (
            <button
              type="button"
              className="primary-btn settings-action-btn"
              disabled={!canEdit}
              onClick={() => setShowAdvance(true)}
            >
              {t.advanceMonthButton}
            </button>
          )}
        </section>

        <section className="card settings-card settings-area-reset">
          <h3 className="settings-section-title danger-zone-title">{t.resetTitle}</h3>
          <button
            type="button"
            className="danger-outline-btn"
            disabled={!canEdit || !isOwner}
            onClick={openReset}
          >
            {t.resetLedgerButton}
          </button>
        </section>

        {isOwner && (
          <AnnouncementSettingsSection state={state} onSave={onSetAnnouncement} t={t} />
        )}

        {isOwner && (
          <CoManagersSection state={state} onSave={onSetCoManagers} t={t} />
        )}

        {isOwner && (
          <EmergencySettingsSection state={state} onSave={onSetEmergencySettings} lang={lang} t={t} />
        )}

        <BackupSection
          state={state}
          canEdit={canEdit}
          isOwner={isOwner}
          ledgerId={ledgerId}
          t={t}
          showToast={showToast}
          onRestore={(backup, _filename) => {
            // Extract backup info for confirmation modal
            const backupDate = backup.exportedAt
              ? new Date(backup.exportedAt).toLocaleString(lang === "en" ? "en-US" : "ar-EG")
              : t.defaultLedgerName;
            const backupMonth = backup.ledger.currentMonth;
            const backupCount = backup.ledger.members.length;

            if (window.confirm(
              fill(t.restoreBackupConfirm, {}) + "\n\n" +
              fill(t.restoreBackupConfirmDetails, { date: backupDate, month: backupMonth, count: backupCount })
            )) {
              return restoreLedger(backup, ledgerId);
            }
            return false;
          }}
        />

        {isOwner && (
          <AutoBackupsSection ledgerId={ledgerId} lang={lang} t={t} showToast={showToast} onRestoreAutoBackup={onRestoreAutoBackup} />
        )}
        {userUid && <PinSettingsSection uid={userUid} t={t} showToast={showToast} />}
      </div>

      <AuditLogSection state={state} lang={lang} t={t} />

      {payingMember && (
        <PaymentModal
          member={payingMember}
          state={state}
          onClose={() => setPayingMember(null)}
          onConfirm={onRecordPayment}
          onClear={(id) => onSetPaid(id, false)}
          t={t}
        />
      )}

      {qrMember && (
        <QrModal member={qrMember} ledgerId={ledgerId} memberToken={state.memberToken} onClose={() => setQrMember(null)} t={t} />
      )}

      {memberToDelete && (
        <Modal
          title={fill(t.deleteMemberTitle, { name: memberToDelete.name })}
          onClose={() => setMemberToDelete(null)}
          onConfirm={confirmDelete}
          confirmLabel={t.deleteAction}
          confirmVariant="danger"
          busy={modalBusy}
          t={t}
        >
          <p className="modal-text">{t.deleteMemberText}</p>
        </Modal>
      )}

      {showAdvance && (
        <Modal
          title={t.advanceConfirmTitle}
          onClose={() => setShowAdvance(false)}
          onConfirm={confirmAdvance}
          confirmLabel={t.advanceConfirmButton}
          busy={modalBusy}
          t={t}
        >
          <div>
            <LeaderRow
              label={t.currentMonthText}
              value={fill(t.monthAndLabel, {
                month,
                label: monthLabelForLang(state.currentMonthLabel, lang),
              })}
            />
            <LeaderRow label={t.receiver} value={currentReceiver ? currentReceiver.name : "—"} />
            <LeaderRow
              label={t.nextMonthTitle}
              value={fill(t.monthAndLabel, {
                month: month + 1,
                label: monthLabelForLang(nextLabel, lang),
              })}
            />
            <LeaderRow
              label={t.nextReceiverText}
              value={nextReceiver ? nextReceiver.name : "—"}
            />
          </div>
        </Modal>
      )}

      {showReset && (
        <Modal
          title={t.resetConfirmTitle}
          onClose={() => setShowReset(false)}
          onConfirm={confirmReset}
          confirmLabel={t.resetConfirmButton}
          confirmVariant="danger"
          busy={modalBusy}
          t={t}
        >
          <p className="modal-text">{t.resetIntroText}</p>
          <ul className="modal-list">
            <li>{t.resetBullet1}</li>
            <li>{t.resetBullet2}</li>
            <li>{t.resetBullet3}</li>
            <li>{t.resetBullet4}</li>
          </ul>
          <div className="settings-field" style={{ marginBottom: 0 }}>
            <label htmlFor="reset-start-label">{t.resetStartMonthLabel}</label>
            <select
              id="reset-start-label"
              className="settings-input"
              value={resetLabel}
              disabled={modalBusy || !canEdit}
              onChange={(e) => setResetLabel(e.target.value)}
            >
              {ARABIC_MONTHS.map((monthName) => (
                <option key={monthName} value={monthName}>
                  {monthLabelForLang(monthName, lang)}
                </option>
              ))}
            </select>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- Stage 24: local PIN lock screen ----------
function PinLockScreen({ uid, lang, t, onUnlocked }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const remaining = pinLockRemainingSeconds(uid, nowMs);

  useEffect(() => {
    if (remaining <= 0) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [remaining]);

  async function unlock() {
    if (busy || remaining > 0) return;
    setError("");
    if (!isValidPin(pin)) { setError(t.pinInvalid); return; }
    setBusy(true);
    const ok = await verifyPin(uid, pin);
    setBusy(false);
    if (ok) {
      onUnlocked();
    } else {
      setPin("");
      setNowMs(Date.now());
      setError(pinLockRemainingSeconds(uid) > 0 ? fill(t.pinLockout, { seconds: pinLockRemainingSeconds(uid) }) : t.pinWrong);
    }
  }

  return (
    <div className="page page-enter pin-lock-page">
      <section className="card pin-lock-card">
        <h2 className="pin-lock-title">{t.pinTitle}</h2>
        <p className="small-muted">{t.pinLocalNote}</p>
        <div className="settings-field">
          <label htmlFor="pin-unlock-input">{t.pinEnter}</label>
          <input
            id="pin-unlock-input"
            className="settings-input"
            type="password"
            inputMode="numeric"
            maxLength="4"
            autoFocus
            value={pin}
            disabled={busy || remaining > 0}
            aria-invalid={Boolean(error)}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") unlock(); }}
          />
        </div>
        {remaining > 0 && <p className="field-error" role="alert">{fill(t.pinLockout, { seconds: remaining })}</p>}
        {error && remaining <= 0 && <p className="field-error" role="alert">{error}</p>}
        <button type="button" className="primary-btn pin-unlock-btn" disabled={busy || remaining > 0} onClick={unlock}>
          {t.pinUnlock}
        </button>
        <p className="small-muted" lang={lang === "en" ? "en" : undefined}>{lang === "ar" ? "حماية على الجهاز ده بس" : t.pinLocalNote}</p>
      </section>
    </div>
  );
}

function routePathFromHash() {
  try {
    const hash = window.location.hash || "";
    const path = hash.replace(/^#/, "").split("?")[0];
    return path || "/";
  } catch {
    return "/";
  }
}

// ---------- App root ----------

export default function App() {
  const theme = useTheme();
  const [ledgerId, setLedgerId] = useState(readLedgerIdFromHash);
  const [cachedLedger] = useState(() => loadCachedLedger(readLedgerIdFromHash()));
  const [state, setState] = useState(() =>
    cachedLedger ? { ...cachedLedger, needsSetup: false } : null,
  );
  const [fromCache, setFromCache] = useState(Boolean(cachedLedger));
  const [online, setOnline] = useState(navigator.onLine);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const [lang, setLangState] = useState(readLang);
  const t = STRINGS[lang];
  const [installPromptEvent, setInstallPromptEvent] = useState(
    () => window.__gameyaInstallPrompt || null,
  );
  const [installDismissed, setInstallDismissed] = useState(() => {
    try {
      return window.localStorage.getItem("gameya-install-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [standalone] = useState(isStandaloneDisplay);
  const [iosSafari] = useState(isIosSafari);
  const [updateAvailable, setUpdateAvailable] = useState(
    () => Boolean(window.__gameyaUpdateAvailable),
  );
  const [routePath, setRoutePath] = useState(routePathFromHash);
  const [pinUnlockNonce, setPinUnlockNonce] = useState(0);

  useEffect(() => {
    function onHash() {
      setRoutePath(routePathFromHash());
    }
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onHash);
    // React Router pushState navigations fire neither event.
    const timer = setInterval(onHash, 1000);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onHash);
      clearInterval(timer);
    };
  }, []);

  function setLang(next) {
    if (next !== "ar" && next !== "en") return;
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Storage unavailable; language still applies for this session.
    }
  }

  function toggleLang() {
    setLang(lang === "en" ? "ar" : "en");
  }

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Foreground push (app open): show the notification text as a toast.
  // No-op when push is not configured or unsupported.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe = null;
    onForegroundPushMessage((text) => {
      if (!cancelled) showToast(text);
    })
      .then((unsub) => {
        if (cancelled) unsub();
        else unsubscribe = unsub;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [showToast]);

  // Keep <html lang/dir> in sync with the chosen language.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "en" ? "ltr" : "rtl";
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Storage unavailable; language still applies for this session.
    }
  }, [lang]);

  // Set document.title to match the ledger name
  useEffect(() => {
    if (state) {
      document.title = state.name || t.defaultLedgerName;
    }
  }, [state, t]);

  // Install prompt: stash the deferred event (main.jsx also captures it
  // before first paint and re-dispatches it as a custom event).
  useEffect(() => {
    function onBeforeInstallPrompt(event) {
      event.preventDefault();
      window.__gameyaInstallPrompt = event;
      setInstallPromptEvent(event);
    }
    function onInstallPromptEvent() {
      if (window.__gameyaInstallPrompt) {
        setInstallPromptEvent(window.__gameyaInstallPrompt);
      }
    }
    function onAppInstalled() {
      window.__gameyaInstallPrompt = null;
      setInstallPromptEvent(null);
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("gameya:install-prompt", onInstallPromptEvent);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("gameya:install-prompt", onInstallPromptEvent);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  // Service-worker update detected in main.jsx.
  useEffect(() => {
    function onUpdateAvailable() {
      setUpdateAvailable(true);
    }
    window.addEventListener("gameya:update-available", onUpdateAvailable);
    return () => {
      window.removeEventListener("gameya:update-available", onUpdateAvailable);
    };
  }, []);

  useEffect(() => {
    function handleOnline() {
      setOnline(true);
    }
    function handleOffline() {
      setOnline(false);
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Keep the selected ledger in sync with the ?l= hash param so internal
  // navigation to another ledger resubscribes to that document.
  useEffect(() => {
    function onHashChange() {
      setLedgerId(readLedgerIdFromHash());
    }
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onHashChange);
    };
  }, []);

  const subscribedLedgerRef = useRef(ledgerId);

  // Ledger subscription: the document in Firestore is the source of truth.
  // Layout effect so a ledger switch unsubscribes/resubscribes and resets
  // to the selected ledger's cache (or loading) before the next paint —
  // the previous ledger's data is never painted under the new ledger.
  useLayoutEffect(() => {
    if (subscribedLedgerRef.current !== ledgerId) {
      subscribedLedgerRef.current = ledgerId;
      const cachedForLedger = loadCachedLedger(ledgerId);
      setState(cachedForLedger ? { ...cachedForLedger, needsSetup: false } : null);
      setFromCache(Boolean(cachedForLedger));
      setLoading(!cachedForLedger);
      setLoadError(false);
    }
    // Callbacks from a previous ledger's subscription must never overwrite
    // the newly selected ledger's state after a switch.
    let active = true;
    function showCachedOrError() {
      if (!active) return;
      const cached = loadCachedLedger(ledgerId);
      if (!cached) {
        setState(null);
        setFromCache(false);
        setLoadError(true);
        setLoading(false);
        return;
      }
      setState({ ...cached, needsSetup: false });
      setFromCache(true);
      setLoading(false);
      setLoadError(false);
    }
    let unsub;
    try {
      unsub = subscribeLedger(
        (data) => {
          if (!active) return;
          // A missing non-family ledger shows the error/empty state,
          // never the family demo seed.
          if (data.needsSetup && normalizeLedgerId(ledgerId) !== "family") {
            setState(null);
            setFromCache(false);
            setLoadError(true);
            setLoading(false);
            return;
          }
          // Never replace a cached real ledger with the demo seed.
          if (data.needsSetup && loadCachedLedger(ledgerId)) {
            showCachedOrError();
            return;
          }
          setState(data);
          setFromCache(false);
          setLoading(false);
          setLoadError(false);
        },
        () => {
          showCachedOrError();
        },
        ledgerId,
      );
    } catch {
      showCachedOrError();
    }
    return () => {
      active = false;
      if (unsub) unsub();
    };
  }, [retryNonce, ledgerId]);

  function handleRetry() {
    setLoading(true);
    setLoadError(false);
    setRetryNonce((n) => n + 1);
  }

  // Any Google user may sign in. Ahmed additionally claims the family
  // ledger once (transaction, never overwriting an existing ownerUid).
  useEffect(() => {
    const unsub = subscribeAuth((u) => {
      setUser(u || null);
      setAuthReady(true);
      if (u && u.email === MANAGER_EMAIL) {
        claimFamilyLedger(u)
          .then((claimed) => {
            if (!claimed) return ensureSeeded("family");
            return null;
          })
          .catch(() => showToast(t.writeError));
      }
    });
    return unsub;
  }, [showToast, t]);

  const isOwner = Boolean(user && state && state.ownerUid && user.uid === state.ownerUid);
  const isCoManager = Boolean(user && state && !isOwner && isCoManagerEmail(state, user.email));
  const canEdit = (isOwner || isCoManager) && online && !fromCache;
  const [pendingClaims, setPendingClaims] = useState([]);

  useEffect(() => {
    return subscribePendingPaymentClaims(ledgerId, setPendingClaims, () => setPendingClaims([]));
  }, [ledgerId]);
  const authMode = !user ? "out" : "in";

  async function handleSignIn() {
    try {
      await signInManager();
    } catch (err) {
      if (
        err?.code === "auth/popup-closed-by-user" ||
        err?.code === "auth/cancelled-popup-request"
      ) {
        return;
      }
      showToast(t.authError);
    }
  }

  async function handleSignOut() {
    try {
      await signOutManager();
    } catch {
      showToast(t.authError);
    }
  }

  async function handleRecordPayment(id, amount) {
    if (!canEdit) return false;
    try {
      await recordPayment(id, amount, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleUpdatePhone(id, phone) {
    if (!canEdit) return false;
    if (!isValidPhoneInput(phone)) {
      showToast(t.phoneInvalid);
      return false;
    }
    try {
      const ok = await updateMemberPhone(id, phone, ledgerId);
      if (!ok) showToast(t.phoneInvalid);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAdd(name) {
    if (!canEdit) return false;
    try {
      await addMember(name, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleUpdateSettings(data) {
    if (!canEdit) return false;
    try {
      await updateSettings(data, ledgerId);
      showToast(t.savedData);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleRenameMember(id, name) {
    if (!canEdit) return false;
    try {
      await renameMember(id, name, ledgerId);
      showToast(t.savedName);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleMoveMember(id, direction) {
    if (!canEdit) return false;
    try {
      await moveMember(id, direction, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleDeleteMember(id) {
    if (!canEdit) return false;
    try {
      await deleteMember(id, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetPaid(id, paid) {
    if (!canEdit) return false;
    try {
      await setPaid(id, paid, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetPaidForMonth(month, memberId, paid) {
    if (!canEdit) return false;
    try {
      await setPaidForMonth(month, memberId, paid, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAdvanceMonth() {
    if (!canEdit) return null;
    try {
      return await advanceMonth(ledgerId);
    } catch {
      showToast(t.writeError);
      return null;
    }
  }

  async function handleResetLedger(startLabel) {
    if (!canEdit) return false;
    try {
      await resetLedger(startLabel, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleCreateLedger(data) {
    if (!user) {
      showToast(t.signInRequired);
      return null;
    }
    try {
      const id = await createLedger(data);
      showToast(t.ledgerCreated);
      return id;
    } catch (err) {
      if (err?.code === FREE_LIMIT_ERROR_CODE) showToast(t.freeLimitMessage);
      else if (err?.code === "auth-required") showToast(t.signInRequired);
      else showToast(t.writeError);
      return null;
    }
  }

  async function handleRequestUpgrade(period = "annual") {
    if (!user) {
      showToast(t.signInRequired);
      return;
    }
    try {
      await createUpgradeRequest({ ledgerId, period });
      showToast(t.upgradeRequested);
    } catch (err) {
      if (err?.code === "auth-required") showToast(t.signInRequired);
      else showToast(t.upgradeRequestFailed);
    }
  }

  async function handleCreateClaim({ memberId, month, amount, file }) {
    try {
      let receipt;
      if (file) {
        try {
          receipt = await compressReceiptImage(file);
        } catch (err) {
          return {
            ok: false,
            errorText: err?.code === "receipt-too-large" ? t.claimReceiptTooLarge : t.claimReceiptInvalid,
          };
        }
      }
      await createPaymentClaim({ ledgerId, memberId, month, amount, receipt });
      showToast(t.claimCreatedToast);
      return { ok: true };
    } catch {
      return { ok: false, errorText: t.writeError };
    }
  }

  async function handleApproveClaim(claim, amount) {
    if (!canEdit) return false;
    try {
      await approvePaymentClaim(claim, amount);
      showToast(t.claimApprovedToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleRejectClaim(claim) {
    if (!canEdit) return false;
    try {
      await rejectPaymentClaim(claim);
      showToast(t.claimRejectedToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSwapTurns(firstId, secondId) {
    if (!isOwner || !canEdit) return false;
    try {
      await swapMemberTurns(firstId, secondId, ledgerId);
      showToast(t.swapDoneToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetAnnouncement(text) {
    if (!isOwner || !canEdit) return false;
    try {
      await setAnnouncement(text, ledgerId);
      showToast(t.announcementSaved);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetCoManagers(emails) {
    if (!isOwner || !canEdit) return false;
    try {
      await setCoManagerEmails(emails, ledgerId);
      showToast(t.coManagerSaved);
      return true;
    } catch {
      showToast(t.errCoManagerEmail);
      return false;
    }
  }

  async function handleUpdateShare(id, share) {
    if (!isOwner || !canEdit) return false;
    try {
      await updateMemberShare(id, share, ledgerId);
      showToast(t.shareSaved);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAuctionBid(memberId, amount) {
    if (!isOwner || !canEdit) return false;
    try {
      await addAuctionBid(memberId, amount, ledgerId);
      showToast(t.auctionSavedToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAuctionApprove(memberId) {
    if (!isOwner || !canEdit) return false;
    try {
      await approveAuctionWinner(memberId, ledgerId);
      showToast(t.auctionSavedToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAuctionClear() {
    if (!isOwner || !canEdit) return false;
    try {
      await clearAuction(ledgerId);
      showToast(t.auctionSavedToast);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleApplyDraw(order, seed) {
    if (!isOwner || !canEdit) return false;
    try {
      const ok = await applyDraw(order, seed, ledgerId);
      if (ok) showToast(t.drawDoneToast);
      else showToast(t.writeError);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetEmergencySettings(enabled, monthlyPerMember) {
    if (!isOwner || !canEdit) return false;
    try {
      const ok = await setEmergencySettings(enabled, monthlyPerMember, ledgerId);
      if (ok) showToast(t.savedData);
      else showToast(t.errAmount);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAddEmergencyEntry(entry) {
    if (!isOwner || !canEdit) return false;
    try {
      const ok = await addEmergencyEntry(entry, ledgerId);
      if (ok) showToast(t.emergencySavedToast);
      else showToast(t.emergencyInsufficient);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSavePayoutSplit(month, memberId, parts) {
    if (!isOwner || !canEdit) return false;
    try {
      const ok = await setPayoutSplit(month, memberId, parts, ledgerId);
      if (ok) showToast(t.payoutSplitSaveToast);
      else showToast(t.writeError);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleMarkPayoutPartPaid(month, memberId, partIndex, paid) {
    if (!isOwner || !canEdit) return false;
    try {
      await markPayoutPartPaid(month, memberId, partIndex, paid, ledgerId);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleUpdateGuarantor(id, guarantor) {
    if (!isOwner || !canEdit) return false;
    if (!isValidPhoneInput(guarantor?.phone)) {
      showToast(t.phoneInvalid);
      return false;
    }
    try {
      const ok = await updateMemberGuarantor(id, guarantor, ledgerId);
      if (ok) showToast(t.guarantorSaved);
      else showToast(t.phoneInvalid);
      return ok;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleRestoreAutoBackup(item) {
    if (!isOwner || !canEdit || !item) return false;
    try {
      return await restoreLedger({ exportedAt: item.exportedAt || item.at, ledgerId: item.ledgerId, ledger: item.ledger }, ledgerId);
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleDeleteLedger(id) {
    if (!user) return false;
    if (id === ledgerId) return false;
    try {
      await deleteLedger(id);
      showToast(t.ledgerDeleted);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  function handleShareRoot() {
    shareOrCopy(rootLink(ledgerId), t.copyLedgerLink, showToast, t.writeError);
  }

  function handleShareMember(member) {
    shareOrCopy(
      memberLink(member.id, ledgerId, state?.memberToken),
      t.linkCopied,
      showToast,
      t.writeError,
    );
  }

  async function handleInstall() {
    if (!installPromptEvent) return;
    const promptEvent = installPromptEvent;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Prompt already used or unavailable; just clear it below.
    } finally {
      window.__gameyaInstallPrompt = null;
      setInstallPromptEvent(null);
    }
  }

  function handleDismissInstall() {
    setInstallDismissed(true);
    try {
      window.localStorage.setItem("gameya-install-dismissed", "1");
    } catch {
      // Storage unavailable; card stays hidden for this session only.
    }
  }

  const installCard = {
    visible:
      !installDismissed && !standalone && Boolean(installPromptEvent || iosSafari),
    ios: !installPromptEvent && iosSafari,
    onInstall: handleInstall,
    onDismiss: handleDismissInstall,
  };

  const headerProps = {
    needsSetup: Boolean(state?.needsSetup) && !fromCache,
    loadError: loadError && !fromCache,
    onRetry: handleRetry,
    authMode,
    userName: user ? user.displayName || user.email || "" : "",
    userPhotoURL: user?.photoURL || null,
    onSignIn: handleSignIn,
    onSignOut: handleSignOut,
    onShareRoot: handleShareRoot,
    effectiveTheme: theme.effectiveTheme,
    onToggleTheme: theme.toggleTheme,
    lang,
    t,
    onToggleLang: toggleLang,
  };

  const managerRoutes = ["/", "/members", "/schedule", "/settings", "/member", "/admin"];
  const pinUnlockedThisSession = pinUnlockNonce >= 0 && user ? isPinUnlockedForSession(user.uid) : true;
  const needsPinLock = Boolean(user && state && hasPin(user.uid) && !pinUnlockedThisSession && managerRoutes.includes(routePath));

  let content;
  if (needsPinLock) {
    content = (
      <PinLockScreen
        uid={user.uid}
        lang={lang}
        t={t}
        onUnlocked={() => setPinUnlockNonce((n) => n + 1)}
      />
    );
  } else if (!state) {
    content = (
      <div className="page page-enter" key="loading">
        {loadError ? (
          <div className="loading-wrap">
            <ErrorBanner onRetry={handleRetry} t={t} />
          </div>
        ) : (
          <div className="loading-wrap" aria-busy={loading}>
            <div className="spinner" aria-hidden="true" />
            <p className="loading-text">{t.loadingLedger}</p>
          </div>
        )}
      </div>
    );
  } else {
    content = (
      <HashRouter>
        <LedgerIdSync onLedgerIdChange={setLedgerId} />
        <Routes>
          <Route
            path="/"
            element={
              <Home
                state={state}
                canEdit={canEdit}
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onRecordPayment={handleRecordPayment}
                onClearPayment={(id) => handleSetPaid(id, false)}
                onShareRoot={handleShareRoot}
                lang={lang}
                t={t}
                installCard={installCard}
                ledgerId={ledgerId}
                pendingClaims={pendingClaims}
                onApproveClaim={handleApproveClaim}
                onRejectClaim={handleRejectClaim}
                isOwner={isOwner}
                userUid={user?.uid || ""}
                onAdvanceMonth={handleAdvanceMonth}
                onAddEmergencyEntry={handleAddEmergencyEntry}
                onSavePayoutSplit={handleSavePayoutSplit}
                onMarkPayoutPartPaid={handleMarkPayoutPartPaid}
              />
            }
          />
          <Route
            path="/members"
            element={
              <Members
                state={state}
                canEdit={canEdit}
                isOwner={isOwner}
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onAdd={handleAdd}
                onShareMember={handleShareMember}
                ledgerId={ledgerId}
                lang={lang}
                t={t}
              />
            }
          />
          <Route
            path="/schedule"
            element={
              <Schedule
                state={state}
                canEdit={canEdit}
                isOwner={isOwner}
                canSwap={isOwner && canEdit}
                onSwapTurns={handleSwapTurns}
                canAuction={isOwner && canEdit}
                onAuctionBid={handleAuctionBid}
                onAuctionApprove={handleAuctionApprove}
                onAuctionClear={handleAuctionClear}
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onSetPaidForMonth={handleSetPaidForMonth}
                onApplyDraw={handleApplyDraw}
                onSavePayoutSplit={handleSavePayoutSplit}
                onMarkPayoutPartPaid={handleMarkPayoutPartPaid}
                lang={lang}
                t={t}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <Settings
                key={ledgerId}
                state={state}
                isOwner={isOwner}
                isCoManager={isCoManager}
                userUid={user?.uid || ""}
                canEdit={canEdit}
                online={online}
                fromCache={fromCache}
                authReady={authReady}
                headerProps={headerProps}
                onSignIn={handleSignIn}
                showToast={showToast}
                onUpdateSettings={handleUpdateSettings}
                onRenameMember={handleRenameMember}
                onMoveMember={handleMoveMember}
                onDeleteMember={handleDeleteMember}
                onSetPaid={handleSetPaid}
                onRecordPayment={handleRecordPayment}
                onUpdatePhone={handleUpdatePhone}
                onAdvanceMonth={handleAdvanceMonth}
                onResetLedger={handleResetLedger}
                onCreateLedger={handleCreateLedger}
                onDeleteLedger={handleDeleteLedger}
                onRequestUpgrade={handleRequestUpgrade}
                onSetAnnouncement={handleSetAnnouncement}
                onSetCoManagers={handleSetCoManagers}
                onUpdateShare={handleUpdateShare}
                onUpdateGuarantor={handleUpdateGuarantor}
                onSetEmergencySettings={handleSetEmergencySettings}
                onRestoreAutoBackup={handleRestoreAutoBackup}
                userEmail={user?.email || ""}
                ledgerId={ledgerId}
                themePreference={theme.preference}
                onThemePreferenceChange={theme.setPreference}
                lang={lang}
                t={t}
                onLangChange={setLang}
              />
            }
          />
          <Route
            path="/pricing"
            element={<Pricing t={t} user={user} />}
          />
          <Route
            path="/admin"
            element={
              <Admin
                user={user}
                lang={lang}
                t={t}
                showToast={showToast}
              />
            }
          />
          <Route
            path="/view"
            element={
              <MemberView
                state={state}
                needsSetup={Boolean(state.needsSetup) && !fromCache}
                loadError={loadError && !fromCache}
                onRetry={handleRetry}
                online={online}
                fromCache={fromCache}
                lang={lang}
                t={t}
                ledgerId={ledgerId}
                showToast={showToast}
                onCreateClaim={handleCreateClaim}
              />
            }
          />
          <Route
            path="/member"
            element={
              <MemberProfile
                state={state}
                lang={lang}
                t={t}
                showToast={showToast}
                isOwner={isOwner}
              />
            }
          />
          <Route
            path="*"
            element={
              <Home
                state={state}
                canEdit={canEdit}
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onRecordPayment={handleRecordPayment}
                onClearPayment={(id) => handleSetPaid(id, false)}
                onShareRoot={handleShareRoot}
                lang={lang}
                t={t}
                installCard={installCard}
                ledgerId={ledgerId}
                pendingClaims={pendingClaims}
                onApproveClaim={handleApproveClaim}
                onRejectClaim={handleRejectClaim}
                isOwner={isOwner}
                userUid={user?.uid || ""}
                onAdvanceMonth={handleAdvanceMonth}
                onAddEmergencyEntry={handleAddEmergencyEntry}
                onSavePayoutSplit={handleSavePayoutSplit}
                onMarkPayoutPartPaid={handleMarkPayoutPartPaid}
              />
            }
          />
        </Routes>
      </HashRouter>
    );
  }

  return (
    <>
      {content}
      {state && <PrintSummarySection state={state} lang={lang} t={t} />}
      {state && <PdfReportSection state={state} lang={lang} t={t} />}
      {updateAvailable && (
        <div className="update-bar" role="status">
          <span className="update-bar-text">{t.updateAvailableText}</span>
          <button
            type="button"
            className="update-btn"
            onClick={() => window.location.reload()}
          >
            {t.updateNowButton}
          </button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
