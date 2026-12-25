import { NavLink, Link, useSearchParams, useLocation } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { fill, countWords } from "./i18n";
import { OfflineBanner } from "./App";
import {
  isPaid,
  memberPaidAmount,
  memberDueAmount,
  memberShare,
  totalDueAmount,
  applicableLateFee,
  payoutAmount,
  auctionWinnerMember,
  auctionDiscount,
  normalizePhone,
  formatMoney,
  normalizeGuarantor,
  normalizeHonours,
  honoursForMember,
  topMemberForMonth,
  ARABIC_MONTHS,
  exportBackup,
  normalizeLedgerId,
  certificateEligible,
  memberMonthsCompleted,
  memberTotalPaidAmount,
} from "./data/store";
import { monthLabelForLang } from "./i18n";
import {
  formatDual,
  formatDualForEntry,
  egpSuffix,
  egpSuffixForEntry,
  unitForMode,
  longUnitForMode,
  currencyConfigFor,
  monthCollectedLabel,
  memberTotalPaidLabel,
  paymentEgpAmount,
} from "./currency";
import { dueInfo } from "./due";
import {
  reliabilityForMember,
  paymentStreak,
  isAnomalyMember,
} from "./forecast";

// --- Stage 25 reliability / streak chips (owner-only at call sites) ---

function reliabilityLabel(band, t) {
  if (band === "good") return t.reliabilityGood;
  if (band === "sometimes") return t.reliabilitySometimes;
  return t.reliabilityRisk;
}

export function ReliabilityChip({ state, memberId, t }) {
  const rel = reliabilityForMember(state, memberId);
  const cls = rel.band === "good" ? "chip-paid" : rel.band === "sometimes" ? "chip-partial" : "chip-unpaid";
  return (
    <span className={`chip ${cls} reliability-chip`}>
      {fill(t.reliabilityChip, { label: reliabilityLabel(rel.band, t), score: rel.score })}
    </span>
  );
}

export function StreakBadge({ state, memberId, lang, t }) {
  const streak = paymentStreak(state, memberId);
  if (streak < 3) return null;
  return (
    <span className="chip chip-paid reliability-chip">
      {fill(t.streakBadge, { count: countWords(lang, t, streak, "month") })}
    </span>
  );
}

export function AnomalyChip({ state, memberId, t }) {
  if (!isAnomalyMember(state, memberId)) return null;
  return <span className="chip chip-partial reliability-chip">{t.anomalyNote}</span>;
}

export function CrownIcon() {
  return (
    <svg className="crown-icon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
      <path d="M3 8.5 7.5 12 12 5l4.5 7L21 8.5 19.8 18H4.2L3 8.5Z" />
      <rect x="4" y="19" width="16" height="2" rx="1" />
    </svg>
  );
}

// Stage 26 honour board: show the live leader once at least one month
// is complete, regardless of whether past winners were stored in honours.
export function HonourBoard({ state, lang, t, showScore = false }) {
  const honours = normalizeHonours(state?.honours);
  if (!Array.isArray(state?.members)) return null;
  if (!honours.length && !(state.currentMonth >= 2)) return null;
  const top = topMemberForMonth(state, state.currentMonth);
  const nameById = new Map(state.members.map((m) => [m.id, m.name]));
  return (
    <section className="card honour-board" aria-label={t.honourTitle}>
      <h2 className="section-title honour-title">
        <CrownIcon /> {t.honourTitle}
      </h2>
      {top && (
        <p className="honour-current">
          <span className="small-muted">{t.honourThisMonth}:</span>{" "}
          <strong>{top.member.name}</strong>
          {showScore && <span className="chip chip-paid reliability-chip">{fill(t.reliabilityChip, { label: reliabilityLabel(top.score >= 85 ? "good" : top.score >= 60 ? "sometimes" : "risk", t), score: top.score })}</span>}
          {top.streak >= 3 && <span className="chip chip-paid reliability-chip">{fill(t.streakBadge, { count: countWords(lang, t, top.streak, "month") })}</span>}
        </p>
      )}
      <div className="honour-list">
        {[...honours].reverse().map((h, i) => (
          <div key={`${h.month}-${h.memberId}-${i}`} className="honour-row">
            <CrownIcon />
            <span>{fill(t.monthOf, { n: h.month })}</span>
            <span className="leader-dots" aria-hidden="true" />
            <span className="member-name">{nameById.get(h.memberId) || h.memberId}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// Stage 26 guarantor chip: only for unpaid members past the due date.
// Call sites gate it to editors/owner; slips never render it.
export function GuarantorChip({ state, member, lang, t }) {
  const guarantor = normalizeGuarantor(member);
  if (!guarantor || !state) return null;
  if (isPaid(state, member.id, state.currentMonth)) return null;
  const info = dueInfo(state, lang);
  if (!info || info.diffDays >= 0) return null;
  const waNumber = normalizePhone(guarantor.phone);
  const text = fill(t.guarantorWaText, {
    name: guarantor.name || member.name,
    ledger: state.name || t.defaultLedgerName,
    member: member.name,
    month: state.currentMonth,
    amount: formatMoney(memberDueAmount(state, member, state.currentMonth)),
    currency: longUnitForMode(currencyConfigFor(state).mode, t),
    egpPart: egpSuffix(memberDueAmount(state, member, state.currentMonth), currencyConfigFor(state), t),
  });
  return (
    <span className="guarantor-chip-row">
      <span className="chip chip-partial reliability-chip">
        {fill(t.guarantorChip, { name: guarantor.name || member.name })}
      </span>
      {waNumber && (
        <a
          className="remind-btn guarantor-wa-btn"
          href={`https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          aria-label={fill(t.guarantorWaAria, { name: guarantor.name || member.name })}
          onClick={(e) => e.stopPropagation()}
        >
          {t.remindButton}
        </a>
      )}
    </span>
  );
}
import {
  isPushConfigured,
  isPushSubscribedLocally,
  subscribeToPushReminders,
  unsubscribeFromPushReminders,
} from "./push";

// --- Small inline SVG icons (stroke 1.8, round caps) ---

export function ShareIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export function ArrowUpIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}

export function ArrowDownIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export function SunIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

export function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

// --- Banners (loading errors and demo data) ---

export function ErrorBanner({ onRetry, t }) {
  return (
    <div className="error-banner" role="alert">
      <span>{t.errorBannerText}</span>
      <button type="button" className="retry-btn" onClick={onRetry}>
        {t.tryAgain}
      </button>
    </div>
  );
}

export function DemoBanner({ t }) {
  return <p className="demo-banner">{t.demoBannerText}</p>;
}

// --- Shared header for the 3 tab screens ---

export function Header({
  state,
  needsSetup,
  loadError,
  onRetry,
  authMode,
  userName,
  userPhotoURL,
  onSignIn,
  onSignOut,
  onShareRoot,
  effectiveTheme,
  onToggleTheme,
  lang,
  t,
  onToggleLang,
}) {
  const [params] = useSearchParams();
  const ledgerId = normalizeLedgerId(params.get("l"));
  const ledgerQuery = ledgerId !== "family" ? `?l=${ledgerId}` : "";
  return (
    <header className="top-head">
      <div className="top-row">
        <div>
          <h1 className="app-title">{state.name || t.defaultLedgerName}</h1>
          <p className="app-sub">
            {fill(t.headerSub, {
              amount: state.monthlyAmount.toLocaleString("en-US"),
              currency: unitForMode(currencyConfigFor(state).mode, t),
              members: countWords(lang, t, state.members.length, "member"),
            })}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="icon-btn lang-btn"
            aria-label={lang === "ar" ? t.languageEnglish : t.languageArabic}
            onClick={onToggleLang}
          >
            {lang === "ar" ? t.toggleToEnglishLabel : t.toggleToArabicLabel}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={effectiveTheme === "dark" ? t.switchToLight : t.switchToDark}
            onClick={onToggleTheme}
          >
            {effectiveTheme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t.shareAria}
            onClick={onShareRoot}
          >
            <ShareIcon />
          </button>
        </div>
      </div>

      <div className="auth-row">
        {authMode !== "out" ? (
          <>
            <span className="manager-pill user-chip">
              {userPhotoURL ? (
                <img className="user-avatar" src={userPhotoURL} alt="" width="24" height="24" />
              ) : (
                <span className="user-avatar user-avatar-fallback" aria-hidden="true">
                  {(userName || "?").trim().charAt(0).toUpperCase() || "?"}
                </span>
              )}
              <span title={fill(t.signedInAs, { name: userName || "" })}>{userName || ""}</span>
            </span>
            <NavLink
              to={`/settings${ledgerQuery}`}
              className="icon-btn gear-link"
              aria-label={t.managerSettings}
            >
              <GearIcon />
            </NavLink>
            <NavLink
              to={`/settings${ledgerQuery ? `${ledgerQuery}&section=ledgers` : "?section=ledgers"}`}
              className="signout-btn ledger-switch-link"
            >
              {t.myLedgersTitle}
            </NavLink>
            <button type="button" className="signout-btn" onClick={onSignOut}>
              {t.signOut}
            </button>
          </>
        ) : (
          <button type="button" className="manager-btn" onClick={onSignIn}>
            {t.signIn}
          </button>
        )}
      </div>

      <nav className="tabs" aria-label={t.mainNavAria}>
        <NavLink to={`/${ledgerQuery}`} end className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          {t.tabThisMonth}
        </NavLink>
        <NavLink to={`/members${ledgerQuery}`} className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          {t.tabMembers}
        </NavLink>
        <NavLink to={`/schedule${ledgerQuery}`} className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          {t.tabSchedule}
        </NavLink>
      </nav>

      {loadError && <ErrorBanner onRetry={onRetry} t={t} />}

      {needsSetup && <DemoBanner t={t} />}
    </header>
  );
}

// --- Soft circle used on Home and on the member slip ---

export function StampCircle({ big, small, tone = "paid", className = "" }) {
  return (
    <div className={`stamp stamp-${tone} ${className}`}>
      <strong>{big}</strong>
      {small ? <span>{small}</span> : null}
    </div>
  );
}

// --- Label ....... value ---

export function LeaderRow({ label, value, tone }) {
  return (
    <div className="leader-row">
      <span className={"leader-label" + (tone ? ` tone-${tone}` : "")}>{label}</span>
      <span className="leader-dots" aria-hidden="true" />
      <span className={"leader-value" + (tone ? ` tone-${tone}` : "")}>{value}</span>
    </div>
  );
}

// --- One unpaid member row on Home ---

export function MemberRow({ member, amountLabel, onPay, canEdit = false, info, remindText, partialRemaining = 0, lateFee = 0, guarantorNode = null, state = null, t }) {
  const note = info?.text ?? t.notPaidYet;
  const tone = info?.tone ?? "muted";
  // Direct chat when the member has a phone; otherwise the picker behavior.
  const waNumber = normalizePhone(member.phone);
  const waHref = waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(remindText || "")}`
    : `https://wa.me/?text=${encodeURIComponent(remindText || "")}`;

  return (
    <div className="member-row">
      <div className="member-info">
        <span className="member-name">{member.name}</span>
        <span className={`member-note note-${tone}`}>{note}</span>
        {partialRemaining > 0 && (
          <span className="chip chip-partial member-partial-chip">
            {t.partialPaid} · {fill(t.remainingAmountText, { amount: formatMoney(partialRemaining), currency: state ? unitForMode(currencyConfigFor(state).mode, t) : t.currencyUnit })}{state ? egpSuffix(partialRemaining, currencyConfigFor(state), t) : ""}
          </span>
        )}
        {lateFee > 0 && (
          <span className="chip chip-partial member-latefee-chip">
            {fill(t.lateFeeChip, { amount: formatMoney(lateFee), currency: state ? unitForMode(currencyConfigFor(state).mode, t) : t.currencyUnit })}{state ? egpSuffix(lateFee, currencyConfigFor(state), t) : ""}
          </span>
        )}
        {guarantorNode}
      </div>
      <span className="member-amount">{amountLabel}</span>
      {canEdit && (
        <span className="member-actions">
          {remindText && (
            <a
              className="remind-btn"
              href={waHref}
              target="_blank"
              rel="noreferrer"
              aria-label={fill(t.remindMemberAria, { name: member.name })}
            >
              {t.remindButton}
            </a>
          )}
          <button
            type="button"
            className="pay-btn"
            onClick={() => onPay(member)}
          >
            {t.markPaidButton}
          </button>
        </span>
      )}
    </div>
  );
}

// --- Fixed bottom primary button ---

export function BottomButton({ label, icon, onClick, type = "button" }) {
  return (
    <button type={type} className="bottom-btn" onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

// --- Count-up number animation hook ---

export function useCountUp(target, duration = 700) {
  const [current, setCurrent] = useState(0);
  const requestRef = useRef();
  const startTimeRef = useRef();
  const previousValueRef = useRef(0);

  useEffect(() => {
    // Check for reduced motion preference
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCurrent(target);
      return;
    }

    const animate = (timestamp) => {
      if (!startTimeRef.current) startTimeRef.current = timestamp;
      const elapsed = timestamp - startTimeRef.current;
      const progress = Math.min(elapsed / duration, 1);
      
      // EaseOutCubic: 1 - (1-t)^3
      const easedProgress = 1 - Math.pow(1 - progress, 3);
      const newValue = Math.round(previousValueRef.current + (target - previousValueRef.current) * easedProgress);
      
      setCurrent(newValue);
      
      if (progress < 1) {
        requestRef.current = requestAnimationFrame(animate);
      }
    };

    requestRef.current = requestAnimationFrame(animate);
    previousValueRef.current = current;

    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [target, duration]);

  return current;
}

// --- Backup/Restore/Print Section in Settings ---

export function BackupSection({ state, canEdit, isOwner = false, ledgerId, t, showToast, onRestore }) {
  const [fileInputRef, setFileInputRef] = useState(null);

  function handleDownload() {
    const backup = exportBackup(state, ledgerId);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gameya-backup-${new Date().toISOString().split("T")[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t.downloadBackupSuccess);
  }

  function handleRestore(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const backup = JSON.parse(event.target.result);
        if (onRestore(backup, file.name)) {
          showToast(t.restoreBackupSuccess);
        } else {
          showToast(t.restoreBackupFileInvalid);
        }
      } catch {
        showToast(t.restoreBackupFileInvalid);
      }
    };
    reader.readAsText(file);
  }

  function handlePrint() {
    setTimeout(() => {
      window.print();
    }, 0);
  }

  // Stage 24 PDF report: print-only full report via window.print. The
  // body class switches the print stylesheet to the PDF section; the
  // existing month-summary print (no class) keeps working unchanged.
  function handlePdfReport() {
    document.body.classList.add("gameya-pdf-mode");
    const done = () => {
      document.body.classList.remove("gameya-pdf-mode");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    setTimeout(() => window.print(), 50);
  }

  // Excel-friendly CSV: UTF-8 BOM so Arabic opens correctly, one row per
  // member with the paid amount per month, plus column/row totals.
  function handleExportExcel() {
    if (!state) return;
    const n = state.members.length;
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const cfg = currencyConfigFor(state);
    const foreign = cfg.mode !== "EGP";
    // Foreign ledgers only: base columns stay first (unchanged numbers),
    // EGP-equivalent columns (snapshot-aware) follow, plus a rate line.
    const header = [
      esc("العضو"),
      ...Array.from({ length: n }, (_, i) => esc(`شهر ${i + 1}`)),
      esc("الإجمالي"),
      ...(foreign
        ? [...Array.from({ length: n }, (_, i) => esc(`شهر ${i + 1} (جنيه)`)), esc("الإجمالي (جنيه)")]
        : []),
    ];
    const lines = [];
    if (foreign) {
      lines.push(
        [esc("عملة الدفتر"), esc(cfg.mode), esc("سعر الصرف (جنيه لكل وحدة)"), cfg.rate ?? "", esc("تاريخ السعر"), esc(cfg.rateUpdatedAt || "")].join(","),
      );
    }
    lines.push(header.join(","));
    const colSums = Array(n).fill(0);
    const colEgpSums = Array(n).fill(0);
    state.members.forEach((member) => {
      const cells = [];
      const egpCells = [];
      let rowTotal = 0;
      let rowEgp = 0;
      for (let m = 1; m <= n; m++) {
        const amt = memberPaidAmount(state, member.id, m);
        colSums[m - 1] += amt;
        rowTotal += amt;
        cells.push(amt);
        if (foreign) {
          const egp = paymentEgpAmount(state, member.id, m) ?? 0;
          colEgpSums[m - 1] += egp;
          rowEgp += egp;
          egpCells.push(egp);
        }
      }
      lines.push([esc(member.name), ...cells, rowTotal, ...egpCells, ...(foreign ? [rowEgp] : [])].join(","));
    });
    const grand = colSums.reduce((a, b) => a + b, 0);
    const grandEgp = colEgpSums.reduce((a, b) => a + b, 0);
    lines.push([esc("الإجمالي"), ...colSums, grand, ...(foreign ? [...colEgpSums, grandEgp] : [])].join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gameya-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <section className="card settings-card backup-section">
      <h3 className="settings-section-title">{t.backupSectionTitle}</h3>
      <div className="backup-actions">
        <button
          type="button"
          className="primary-btn"
          onClick={handleDownload}
          disabled={!canEdit}
        >
          {t.downloadBackup}
        </button>
        <input
          ref={setFileInputRef}
          type="file"
          accept=".json"
          style={{ display: "none" }}
          onChange={handleRestore}
        />
        <button
          type="button"
          className="ghost-btn"
          onClick={() => fileInputRef?.click()}
          disabled={!canEdit}
        >
          {t.restoreBackup}
        </button>
        <button
          type="button"
          className="ghost-btn"
          onClick={handlePrint}
          disabled={!canEdit}
        >
          {t.printSummary}
        </button>
        <button
          type="button"
          className="ghost-btn"
          onClick={handleExportExcel}
          disabled={!canEdit}
        >
          {t.exportExcel}
        </button>
        {isOwner && (
          <button
            type="button"
            className="ghost-btn"
            onClick={handlePdfReport}
            disabled={!canEdit}
          >
            {t.pdfReport}
          </button>
        )}
      </div>
    </section>
  );
}

// --- Print-only month summary (Stage 14) ---
// Rendered always in the DOM; CSS keeps it display:none on screen and
// shows it (only) inside @media print.

export function PrintSummarySection({ state, lang, t }) {
  const month = state.currentMonth;
  const receiver = auctionWinnerMember(state) || state.members[month - 1];
  const amount = state.monthlyAmount;
  const paidThisMonth = state.members.filter((m) => isPaid(state, m.id, month));
  const collected = state.members.reduce((sum, m) => sum + memberPaidAmount(state, m.id, month), 0);
  const remaining = totalDueAmount(state, month) - collected;
  const info = dueInfo(state, lang);
  const [generated] = useState(() =>
    new Date().toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn"),
  );
  const money = (value) => formatDual(value, state, t);
  const cfg = currencyConfigFor(state);
  const unit = unitForMode(cfg.mode, t);

  return (
    <section className="print-summary" aria-hidden="true">
      <h2>{state.name || t.defaultLedgerName}</h2>
      <p>
        {fill(t.monthAndLabel, {
          month,
          label: monthLabelForLang(state.currentMonthLabel, lang),
        })}
      </p>
      <p>
        {t.receiver}: {receiver ? receiver.name : "—"}
      </p>
      <p>
        {t.monthlyAmountLabel}: {money(amount)}
      </p>
      <p>
        {t.paidCount}: {paidThisMonth.length}/{state.members.length}
      </p>
      <p>
        {t.collected}: {monthCollectedLabel(state, month, t)}
      </p>
      <p>
        {t.remaining}: {money(remaining)}
      </p>
      {info?.label ? <p>{info.label}</p> : null}
      <p>{fill(t.printGeneratedAt, { date: generated })}</p>
      <table>
        <thead>
          <tr>
            <th>{t.colMember}</th>
            <th>{t.colThisMonth}</th>
          </tr>
        </thead>
        <tbody>
          {state.members.map((member) => {
            const amt = memberPaidAmount(state, member.id, month);
            const due = memberDueAmount(state, member, month);
            const partial = amt > 0 && amt < due;
            const fee = applicableLateFee(state, month);
            return (
              <tr key={member.id}>
                <td>{member.name}</td>
                <td>
                  {isPaid(state, member.id, month)
                    ? t.statusPaid
                    : partial
                      ? `${t.partialPaid} · ${fill(t.paidAmountText, { amount: formatMoney(amt), currency: unit })}${egpSuffixForEntry(amt, state.payments?.[month]?.[member.id], state, t)} · ${fill(t.remainingAmountText, { amount: formatMoney(due - amt), currency: unit })}${egpSuffix(due - amt, cfg, t)}${fee > 0 ? ` · ${fill(t.lateFeeChip, { amount: formatMoney(fee), currency: unit })}${egpSuffix(fee, cfg, t)}` : ""}`
                      : `${t.statusPending}${fee > 0 ? ` · ${fill(t.lateFeeChip, { amount: formatMoney(fee), currency: unit })}${egpSuffix(fee, cfg, t)}` : ""}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// --- Stage 24: print-only PDF report (all months + member summary) ---
// Shown only when the owner clicks تقرير PDF (body.gameya-pdf-mode);
// the regular month-summary print above is unchanged without that class.
export function PdfReportSection({ state, lang, t }) {
  const money = (value) => formatDual(value, state, t);
  const cfg = currencyConfigFor(state);
  const unit = unitForMode(cfg.mode, t);
  const [generated] = useState(() =>
    new Date().toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn"),
  );
  const winner = auctionWinnerMember(state);
  const discount = auctionDiscount(state);
  function labelForMonth(m) {
    const currentIndex = ARABIC_MONTHS.indexOf(state.currentMonthLabel);
    const idx = (((currentIndex - (state.currentMonth - m)) % 12) + 12) % 12;
    return ARABIC_MONTHS[idx];
  }
  return (
    <section className="pdf-report" aria-hidden="true">
      <h2>{state.name || t.defaultLedgerName}</h2>
      <p>{fill(t.printGeneratedAt, { date: generated })}</p>
      {winner && (
        <p>
          {fill(t.auctionWinner, { name: winner.name })} · {fill(t.auctionDiscount, { amount: formatMoney(discount), currency: unit })}{egpSuffix(discount, cfg, t)}
        </p>
      )}
      <h3>{t.pdfAllMonths}</h3>
      <table>
        <thead>
          <tr>
            <th>{t.colThisMonth}</th>
            <th>{t.receiver}</th>
            <th>{t.pdfPayout}</th>
            <th>{t.collected}</th>
            <th>{t.remaining}</th>
            <th>{t.paidCount}</th>
          </tr>
        </thead>
        <tbody>
          {state.members.map((member, index) => {
            const m = index + 1;
            const collected = state.members.reduce((sum, x) => sum + memberPaidAmount(state, x.id, m), 0);
            const dueTotal = totalDueAmount(state, m);
            const paid = state.members.filter((x) => isPaid(state, x.id, m)).length;
            const isCurrent = m === state.currentMonth;
            const receiverMember = isCurrent && winner ? winner : member;
            return (
              <tr key={m}>
                <td>{fill(t.monthAndLabel, { month: m, label: monthLabelForLang(labelForMonth(m), lang) })}</td>
                <td>{receiverMember ? receiverMember.name : "—"}{isCurrent && winner ? ` (${t.auctionChanged})` : ""}{memberShare(receiverMember) === 0.5 ? ` · ${t.shareHalf}` : ""}</td>
                <td>{money(payoutAmount(state, receiverMember, isCurrent))}</td>
                <td>{monthCollectedLabel(state, m, t)}</td>
                <td>{money(dueTotal - collected)}</td>
                <td>{`${paid}/${state.members.length}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>{t.pdfMemberSummary}</h3>
      <table>
        <thead>
          <tr>
            <th>{t.colMember}</th>
            <th>{t.shareLabel}</th>
            <th>{t.monthsPaid}</th>
            <th>{t.totalPaid}</th>
            <th>{t.remaining}</th>
          </tr>
        </thead>
        <tbody>
          {state.members.map((member) => {
            let monthsPaid = 0;
            let totalPaid = 0;
            let totalDue = 0;
            for (let m = 1; m <= state.currentMonth; m += 1) {
              if (isPaid(state, member.id, m)) monthsPaid += 1;
              totalPaid += memberPaidAmount(state, member.id, m);
              totalDue += memberDueAmount(state, member, m);
            }
            return (
              <tr key={member.id}>
                <td>{member.name}</td>
                <td>{memberShare(member) === 0.5 ? t.shareHalf : t.shareFull}</td>
                <td>{monthsPaid}</td>
                <td>{memberTotalPaidLabel(state, member.id, t, state.currentMonth)}</td>
                <td>{money(Math.max(0, totalDue - totalPaid))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// --- Stats Card on Home ---

export function StatsCard({ state, t }) {
  const month = state.currentMonth;
  const totalMembers = state.members.length;

  // Amount collected across months 1..currentMonth (partial counts partly).
  let collectedSoFar = 0;
  for (let m = 1; m <= month; m++) {
    for (const member of state.members) {
      collectedSoFar += memberPaidAmount(state, member.id, m);
    }
  }

  let denom = 0;
  for (let m = 1; m <= month; m += 1) denom += totalDueAmount(state, m);
  const commitmentRate =
    denom > 0 ? Math.round((collectedSoFar / denom) * 100) : 0;
  let totalOverallDue = 0;
  for (let m = 1; m <= totalMembers; m += 1) {
    totalOverallDue += state.members.reduce((sum, member) => sum + memberDueAmount(state, member, m), 0);
  }
  const remainingOverall = totalOverallDue - collectedSoFar;
  const monthsLeft = totalMembers - month;

  return (
    <section className="card stats-card">
      <h3 className="section-title">{t.statsTitle}</h3>
      <div className="stats-row">
        <LeaderRow label={t.commitmentRate} value={`${commitmentRate}%`} />
      </div>
      <div className="hairline" />
      <div className="stats-row">
        <LeaderRow label={t.collectedSoFar} value={formatDual(collectedSoFar, state, t, { withUnit: false })} />
      </div>
      <div className="hairline" />
      <div className="stats-row">
        <LeaderRow label={t.remainingOverall} value={formatDual(remainingOverall, state, t, { withUnit: false })} />
      </div>
      <div className="hairline" />
      <div className="stats-row">
        <LeaderRow label={t.monthsLeft} value={monthsLeft} />
      </div>
    </section>
  );
}

// --- Search on Members ---

export function SearchInput({ placeholder, value, onChange }) {
  return (
    <input
      type="text"
      className="search-input"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

// --- Push reminders toggle (member slip + member profile) ---
// Without a configured VAPID key it renders the disabled "not set up"
// state; nothing here can crash the slip/profile rendering.

export function PushRemindersCard({ ledgerId, memberId, lang, t, showToast }) {
  const configured = isPushConfigured();
  const [subscribed, setSubscribed] = useState(() =>
    isPushSubscribedLocally(ledgerId, memberId),
  );
  const [busy, setBusy] = useState(false);

  async function enable() {
    if (busy) return;
    setBusy(true);
    const result = await subscribeToPushReminders({ ledgerId, memberId, lang });
    setBusy(false);
    if (result.ok) {
      setSubscribed(true);
      if (showToast) showToast(t.pushEnabledToast);
      return;
    }
    if (!showToast) return;
    if (result.reason === "denied") showToast(t.pushDenied);
    else if (result.reason === "unsupported") showToast(t.pushUnsupported);
    else if (result.reason === "no-vapid") showToast(t.pushNotSetUp);
    else showToast(t.pushError);
  }

  async function disable() {
    if (busy) return;
    setBusy(true);
    await unsubscribeFromPushReminders({ ledgerId, memberId });
    setBusy(false);
    setSubscribed(false);
    if (showToast) showToast(t.pushDisabledToast);
  }

  return (
    <section className="card push-card">
      <p className="push-text">
        {!configured ? t.pushNotSetUp : subscribed ? t.pushEnabledState : t.pushEnable}
      </p>
      {subscribed && configured ? (
        <button type="button" className="ghost-btn push-btn" onClick={disable} disabled={busy}>
          {t.pushDisable}
        </button>
      ) : (
        <button
          type="button"
          className="primary-btn push-btn"
          onClick={enable}
          disabled={busy || !configured}
        >
          {t.pushEnable}
        </button>
      )}
    </section>
  );
}

// --- Member Profile Page ---

export function MemberProfile({ state, lang, t, showToast, isOwner = false }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const wanted = params.get("id");
  const ledgerId = normalizeLedgerId(params.get("l"));
  const membersLink = ledgerId !== "family" ? `/members?l=${ledgerId}` : "/members";
  const member = wanted ? state.members.find((m) => m.id === wanted) : null;
  const month = state.currentMonth;
  const myTurn = state.members.findIndex((m) => m.id === member?.id) + 1;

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
        <OfflineBanner online={true} fromCache={false} t={t} />
        <Link className="settings-home-link profile-back-link" to={membersLink}>
          {t.backToMembers}
        </Link>
        <section className="card slip-card">
          <h2 className="slip-turn">{t.invalidLinkTitle}</h2>
          <p>{t.invalidLinkText}</p>
        </section>
      </div>
    );
  }

  const paidThisMonth = isPaid(state, member.id, month);
  const paidAmtThisMonth = memberPaidAmount(state, member.id, month);
  const partialThisMonth = paidAmtThisMonth > 0 && !paidThisMonth;
  const info = dueInfo(state, lang);

  // The months-paid count only counts fully-paid months; the paid total
  // itself is rendered by memberTotalPaidLabel (snapshot-aware, Stage 27).
  let monthsPaid = 0;
  for (let m = 1; m <= month; m++) {
    if (isPaid(state, member.id, m)) monthsPaid += 1;
  }

  function labelForMonth(m) {
    const currentIndex = ARABIC_MONTHS.indexOf(state.currentMonthLabel);
    const idx = (((currentIndex - (month - m)) % 12) + 12) % 12;
    return ARABIC_MONTHS[idx];
  }

  const reliability = reliabilityForMember(state, member.id);

  return (
    <div className="page page-view page-enter" key={location.pathname}>
      <header className="view-head">
        <h1 className="app-title">{state.name || t.defaultLedgerName}</h1>
        <span className="view-badge">
          <EyeIcon />
          {t.viewOnly}
        </span>
      </header>

      <OfflineBanner online={true} fromCache={false} t={t} />
      <Link className="settings-home-link profile-back-link" to={membersLink}>
        {t.backToMembers}
      </Link>

      <section className="card slip-card">
        <p className="small-muted">{fill(t.memberSlipLabel, { name: member.name })}</p>
        <h2 className="slip-turn">{fill(t.yourTurnMonth, { n: myTurn })}</h2>
        <p className="small-muted">
          {fill(t.monthAndLabel, { month: myTurn, label: member.name })}
        </p>

        <LeaderRow
          label={t.colThisMonth}
          value={
            paidThisMonth
              ? t.statusPaid
              : partialThisMonth
                ? `${t.partialPaid} · ${formatDual(memberDueAmount(state, member, month) - paidAmtThisMonth, state, t)}`
                : t.statusPending
          }
        />
        {partialThisMonth && (
          <>
            <LeaderRow
              label={t.paidAmountText.replace(/\{amount\}.*/, "").trim()}
              value={formatDualForEntry(paidAmtThisMonth, state.payments?.[month]?.[member.id], state, t)}
            />
            <LeaderRow
              label={t.remainingAmountText.replace(/\{amount\}.*/, "").trim()}
              value={formatDual(memberDueAmount(state, member, month) - paidAmtThisMonth, state, t)}
            />
          </>
        )}
        {!paidThisMonth && applicableLateFee(state, month) > 0 && (
          <LeaderRow
            label={t.lateFeeTitle}
            value={formatDual(applicableLateFee(state, month), state, t)}
          />
        )}
        <LeaderRow
          label={t.monthsPaid}
          value={countWords(lang, t, monthsPaid, "month")}
        />
        <LeaderRow
          label={t.totalPaid}
          value={memberTotalPaidLabel(state, member.id, t, month)}
        />
        {honoursForMember(state, member.id).length > 0 && (
          <LeaderRow
            label={fill(t.honoursCount, { count: honoursForMember(state, member.id).length })}
            value={<CrownIcon />}
          />
        )}
        {isOwner && (
          <>
            <LeaderRow
              label={t.reliabilityTitle}
              value={fill(t.reliabilityChip, { label: reliabilityLabel(reliability.band, t), score: reliability.score })}
            />
            <p className="reliability-chip-row">
              <ReliabilityChip state={state} memberId={member.id} t={t} />
              <StreakBadge state={state} memberId={member.id} lang={lang} t={t} />
              <AnomalyChip state={state} memberId={member.id} t={t} />
            </p>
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
      </section>

      {/* Stage 28: Certificate button */}
      {certificateEligible(state, member.id, isOwner) && (
        <section className="card">
          <div className="slip-pay-row">
            <p className="slip-pay-text" style={{ flex: 1 }}>
              {isOwner ? t.certificateOwnerTitle : t.certificateTitle}
            </p>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
                const printWindow = window.open("", "_blank");
                if (printWindow) {
                  const printContent = `
<!DOCTYPE html>
<html lang="${esc(lang)}" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>${esc(t.certificateTitle)} - ${esc(member.name)}</title>
  <style>
    @page { size: A4 landscape; margin: 15mm; }
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      margin: 0;
      padding: 20px;
      color: #1F2933;
      direction: rtl;
    }
    .certificate {
      border: 3px solid #1D4E89;
      border-radius: 15px;
      padding: 40px;
      background: linear-gradient(135deg, #f8f9fa 0%, #ffffff 100%);
      box-shadow: 0 8px 25px rgba(0,0,0,0.15);
      min-height: 170mm;
    }
    .header {
      text-align: center;
      border-bottom: 3px solid #1D4E89;
      padding-bottom: 20px;
      margin-bottom: 30px;
    }
    .title {
      font-size: 32px;
      font-weight: bold;
      color: #1D4E89;
      margin: 0;
    }
    .subtitle {
      font-size: 18px;
      color: #666;
      margin-top: 10px;
    }
    .content {
      margin: 30px 0;
    }
    .name {
      font-size: 28px;
      font-weight: bold;
      color: #1D4E89;
      margin: 20px 0;
      text-align: center;
    }
    .details {
      margin: 20px 0;
      padding: 20px;
      background: #f8f9fa;
      border-radius: 10px;
    }
    .details p {
      margin: 8px 0;
      font-size: 16px;
    }
    .details strong {
      color: #1D4E89;
    }
    .footer {
      text-align: center;
      margin-top: 40px;
      padding-top: 20px;
      border-top: 2px solid #ddd;
    }
    .date {
      font-size: 14px;
      color: #666;
      margin: 0;
    }
    @media print {
      body { margin: 0; padding: 0; }
      .certificate { border: none; box-shadow: none; background: white; }
    }
  </style>
</head>
<body>
  <div class="certificate">
    <div class="header">
      <h1 class="title">شهادة إتمام</h1>
      <p class="subtitle">Certificate of Completion</p>
    </div>
    <div class="content">
      <p class="name">${esc(member.name)}</p>
      <div class="details">
        <p><strong>المشروع:</strong> ${esc(state.name || "")}</p>
        <p><strong>الإجمالي المدفوع:</strong> ${esc(formatDual(memberTotalPaidAmount(state, member.id), state, t))}</p>
        <p><strong>الأشهر المكتملة:</strong> ${memberMonthsCompleted(state, member.id)} من ${state.members.length}</p>
        <p><strong>التاريخ:</strong> ${esc(new Date().toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US"))}</p>
      </div>
    </div>
    <div class="footer">
      <p class="date">تم الإصدار في ${new Date().toLocaleDateString("ar-EG")} - ${new Date().toLocaleDateString("en-US")}</p>
    </div>
  </div>
</body>
</html>
                  `;
                  printWindow.document.write(printContent);
                  printWindow.document.close();
                  printWindow.print();
                }
              }}
            >
              {t.certificateButton}
            </button>
          </div>
        </section>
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
              </span>
              <span className="leader-dots" aria-hidden="true" />
              <span className="num">{index + 1}</span>
            </div>
          );
        })}
      </section>

      <section className="card history-card">
        <h3 className="history-section-title">{t.pastMonthsTitle}</h3>
        <div className="history-body">
          <div className="history-rows">
            {Array.from({ length: month }, (_, i) => i + 1).map((m) => {
              const paid = isPaid(state, member.id, m);
              const amt = memberPaidAmount(state, member.id, m);
              const partial = amt > 0 && !paid;
              return (
                <div key={m} className="history-row">
                  <span className="history-name">
                    {fill(t.monthAndLabel, { month: m, label: monthLabelForLang(labelForMonth(m), lang) })}
                  </span>
                  {partial ? (
                    <span className="chip chip-partial history-status">
                      {t.partialPaid} · {formatDual(memberDueAmount(state, member, m) - amt, state, t)}
                    </span>
                  ) : (
                    <span className={`chip history-status ${paid ? "chip-paid" : "chip-unpaid"}`}>
                      {paid ? t.monthPaid : t.monthUnpaid}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <p className="updated-text">{fill(t.lastUpdatedByManager, { date: new Date(state.lastUpdated).toLocaleString() })}</p>
    </div>
  );
}

// --- Collection by month chart (CSS bars only, no library) ---

export function CollectionChart({ state, t }) {
  const bars = Array.from({ length: Math.max(0, state.currentMonth) }, (_, i) => {
    const m = i + 1;
    const denom = totalDueAmount(state, m);
    const collected = state.members.reduce(
      (sum, member) => sum + memberPaidAmount(state, member.id, m),
      0,
    );
    return { m, collected, pct: denom > 0 ? Math.min(100, (collected / denom) * 100) : 0 };
  });

  return (
    <section className="card chart-card">
      <h3 className="section-title chart-title">{t.collectionByMonth}</h3>
      <div className="chart-bars" role="img" aria-label={t.collectionByMonth}>
        {bars.map((bar) => (
          <div key={bar.m} className="chart-col">
            <span className="chart-value">{formatDual(bar.collected, state, t, { withUnit: false })}</span>
            <div className="chart-track">
              <div className="chart-bar" style={{ height: `${bar.pct}%` }} />
            </div>
            <span className="chart-month">{fill(t.monthOf, { n: bar.m })}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// --- Activity (audit) log in Settings ---

const LOG_ACTION_KEYS = {
  pay: "logPay",
  partial: "logPartial",
  undo: "logUndo",
  advance: "logAdvance",
  restore: "logRestore",
  "member-add": "logMemberAdd",
  "member-delete": "logMemberDelete",
  settings: "logSettings",
  "plan-pro": "logPlanPro",
  "plan-free": "logPlanFree",
  "claim-approve": "logClaimApprove",
  "claim-reject": "logClaimReject",
  "swap-turns": "logSwapTurns",
  announcement: "logAnnouncement",
  "co-manager": "logCoManager",
  share: "logShare",
  "auction-bid": "logAuctionBid",
  "auction-win": "logAuctionWin",
  "auction-clear": "logAuctionClear",
  draw: "logDraw",
  "emergency-settings": "logEmergencySettings",
  "emergency-in": "logEmergencyIn",
  "emergency-out": "logEmergencyOut",
  "payout-split": "logPayoutSplit",
  "payout-part-paid": "logPayoutPartPaid",
  "payout-part-undo": "logPayoutPartUndo",
  guarantor: "logGuarantor",
  "season": "logSeason",
  "currency-rate": "logCurrencyRate",
};

export function AuditLogSection({ state, lang, t }) {
  const log = Array.isArray(state.log) ? state.log : [];
  const entries = [...log].reverse();
  const nameById = new Map(state.members.map((m) => [m.id, m.name]));
  const locale = lang === "en" ? "en-US" : "ar-EG-u-nu-latn";

  return (
    <section className="card settings-card audit-log-section">
      <h3 className="settings-section-title">{t.activityLogTitle}</h3>
      {entries.length === 0 ? (
        <p className="empty-text">{t.logEmpty}</p>
      ) : (
        <div className="audit-log-list">
          {entries.map((entry, i) => {
            const actionText = t[LOG_ACTION_KEYS[entry.action]] || entry.action;
            const parts = [actionText];
            if (entry.memberId && nameById.has(entry.memberId)) parts.push(nameById.get(entry.memberId));
            if (entry.otherMemberId && nameById.has(entry.otherMemberId)) parts.push(nameById.get(entry.otherMemberId));
            if (entry.month) parts.push(fill(t.monthOf, { n: entry.month }));
            if (typeof entry.amount === "number") {
              parts.push(
                entry.rate
                  ? formatDualForEntry(entry.amount, entry, state, t)
                  : `${formatMoney(entry.amount)} ${unitForMode(currencyConfigFor(state).mode, t)}`,
              );
            }
            if (entry.action === "currency-rate") {
              if (entry.currencyMode) parts.push(longUnitForMode(entry.currencyMode, t));
              if (entry.rate) {
                parts.push(fill(t.logCurrencyRateDetail, { rate: formatMoney(entry.rate), date: entry.rateUpdatedAt || "" }));
              }
            }
            if (entry.action === "season-settings") {
              const seasonLabel = t[`season${entry.season.charAt(0).toUpperCase() + entry.season.slice(1)}`];
              parts.push(fill(t.logSeasonDetail, { season: seasonLabel, days: entry.deferDays }));
            }
            const when = entry.at
              ? new Date(entry.at).toLocaleString(locale)
              : "";
            return (
              <div key={`${entry.at || ""}-${i}`} className="audit-log-row">
                <span className="audit-log-text">{parts.join(" · ")}</span>
                {when && <span className="audit-log-date">{when}</span>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
