import { NavLink, Link, useSearchParams, useLocation } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { fill, countWords } from "./i18n";
import { OfflineBanner } from "./App";
import { isPaid, formatMoney, ARABIC_MONTHS } from "./data/store";
import { monthLabelForLang } from "./i18n";
import { dueInfo } from "./due";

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
  onSignIn,
  onSignOut,
  onShareRoot,
  effectiveTheme,
  onToggleTheme,
  lang,
  t,
  onToggleLang,
}) {
  return (
    <header className="top-head">
      <div className="top-row">
        <div>
          <h1 className="app-title">{state.name || t.defaultLedgerName}</h1>
          <p className="app-sub">
            {fill(t.headerSub, {
              amount: state.monthlyAmount.toLocaleString("en-US"),
              currency: t.currencyUnit,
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
        {authMode === "manager" ? (
          <>
            <span className="manager-pill">{t.managerPill}</span>
            <NavLink
              to="/settings"
              className="icon-btn gear-link"
              aria-label={t.managerSettings}
            >
              <GearIcon />
            </NavLink>
            <button type="button" className="signout-btn" onClick={onSignOut}>
              {t.signOut}
            </button>
          </>
        ) : authMode === "other" ? (
          <>
            <span className="manager-note">{t.notManagerNote}</span>
            <button type="button" className="signout-btn" onClick={onSignOut}>
              {t.signOut}
            </button>
          </>
        ) : (
          <button type="button" className="manager-btn" onClick={onSignIn}>
            {t.signInManager}
          </button>
        )}
      </div>

      <nav className="tabs" aria-label={t.mainNavAria}>
        <NavLink to="/" end className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          {t.tabThisMonth}
        </NavLink>
        <NavLink to="/members" className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          {t.tabMembers}
        </NavLink>
        <NavLink to="/schedule" className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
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

export function MemberRow({ member, amountLabel, onPay, canEdit = false, info, remindText, t }) {
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const note = info?.text ?? t.notPaidYet;
  const tone = info?.tone ?? "muted";
  
  const handlePay = async () => {
    if (busy || leaving) return;
    setBusy(true);
    try {
      const success = await onPay(member.id);
      if (success) {
        setLeaving(true);
        setTimeout(() => setLeaving(false), 650);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`member-row ${leaving ? "row-leaving" : ""}`}>
      <div className="member-info">
        <span className="member-name">{member.name}</span>
        <span className={`member-note note-${tone}`}>{note}</span>
      </div>
      <span className="member-amount">{amountLabel}</span>
      {canEdit && (
        <span className="member-actions">
          {remindText && !leaving && (
            <a
              className="remind-btn"
              href={`https://wa.me/?text=${encodeURIComponent(remindText)}`}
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
            onClick={handlePay}
            disabled={busy || leaving}
          >
            {busy ? t.memberBusy : t.markPaidButton}
          </button>
          {leaving && (
            <span className="payment-stamp">{t.paidStampCheck}</span>
          )}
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

export function BackupSection({ canEdit, t, showToast, onRestore }) {
  const [fileInputRef, setFileInputRef] = useState(null);

  function handleDownload() {
    const backup = exportBackup();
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
        if (onRestore(backup, _)) {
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
      </div>
    </section>
  );
}

// --- Print-only month summary (Stage 14) ---
// Rendered always in the DOM; CSS keeps it display:none on screen and
// shows it (only) inside @media print.

export function PrintSummarySection({ state, lang, t }) {
  const month = state.currentMonth;
  const receiver = state.members[month - 1];
  const amount = state.monthlyAmount;
  const paidThisMonth = state.members.filter((m) => isPaid(state, m.id, month));
  const collected = paidThisMonth.length * amount;
  const remaining = (state.members.length - paidThisMonth.length) * amount;
  const info = dueInfo(state, lang);
  const [generated] = useState(() =>
    new Date().toLocaleString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn"),
  );
  const money = (value) => `${formatMoney(value)} ${t.currencyUnit}`;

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
        {t.collected}: {money(collected)}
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
          {state.members.map((member) => (
            <tr key={member.id}>
              <td>{member.name}</td>
              <td>{isPaid(state, member.id, month) ? t.statusPaid : t.statusPending}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// --- Stats Card on Home ---

export function StatsCard({ state, t }) {
  const month = state.currentMonth;
  const totalMembers = state.members.length;
  const totalInstalments = totalMembers * totalMembers;

  // Calculate paid instalments across all months
  let paidInstalments = 0;
  for (let m = 1; m <= month; m++) {
    const paidInMonth = state.members.filter((member) => isPaid(state, member.id, m)).length;
    paidInstalments += paidInMonth;
  }

  const commitmentRate =
    month > 0 && totalMembers > 0
      ? Math.round((paidInstalments / (month * totalMembers)) * 100)
      : 0;
  const collectedSoFar = paidInstalments * state.monthlyAmount;
  const remainingOverall = (totalInstalments - paidInstalments) * state.monthlyAmount;
  const monthsLeft = totalMembers - month;

  return (
    <section className="card stats-card">
      <h3 className="section-title">{t.statsTitle}</h3>
      <div className="stats-row">
        <LeaderRow label={t.commitmentRate} value={`${commitmentRate}%`} />
      </div>
      <div className="hairline" />
      <div className="stats-row">
        <LeaderRow label={t.collectedSoFar} value={formatMoney(collectedSoFar)} />
      </div>
      <div className="hairline" />
      <div className="stats-row">
        <LeaderRow label={t.remainingOverall} value={formatMoney(remainingOverall)} />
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

// --- Member Profile Page ---

export function MemberProfile({ state, lang, t }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const wanted = params.get("id");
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
        <Link className="settings-home-link profile-back-link" to="/members">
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
  const info = dueInfo(state, lang);

  // Total paid so far and months-paid count, both counted from the same
  // payments map the stats card uses (months 1..currentMonth).
  let monthsPaid = 0;
  for (let m = 1; m <= month; m++) {
    if (isPaid(state, member.id, m)) monthsPaid += 1;
  }
  const totalPaid = monthsPaid * state.monthlyAmount;

  function labelForMonth(m) {
    const currentIndex = ARABIC_MONTHS.indexOf(state.currentMonthLabel);
    const idx = (((currentIndex - (month - m)) % 12) + 12) % 12;
    return ARABIC_MONTHS[idx];
  }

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
      <Link className="settings-home-link profile-back-link" to="/members">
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
          value={paidThisMonth ? t.statusPaid : t.statusPending}
        />
        <LeaderRow
          label={t.monthsPaid}
          value={countWords(lang, t, monthsPaid, "month")}
        />
        <LeaderRow
          label={t.totalPaid}
          value={`${formatMoney(totalPaid)} ${t.currencyUnit}`}
        />

        <div className="slip-divider" aria-hidden="true">
          <span className="notch notch-start" />
          <span className="notch notch-end" />
        </div>

        <div className="slip-pay-row">
          <p className="slip-pay-text">
            {fill(t.thisMonthInstalment, {
              amount: formatMoney(state.monthlyAmount),
              currency: t.currencyUnit,
            })}
          </p>
          {paidThisMonth ? (
            <>
              <StampCircle big={t.paidStamp} tone="paid" className="stamp-sm" />
              <span className="member-stamp">{t.paidStampCheck}</span>
            </>
          ) : (
            <StampCircle big={t.statusPending} tone="unpaid" className="stamp-sm" />
          )}
        </div>
        {!paidThisMonth && info && (
          <p className={`small-muted note-${info.tone}`} style={{ marginTop: 8 }}>
            {info.text}
          </p>
        )}
      </section>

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
              return (
                <div key={m} className="history-row">
                  <span className="history-name">
                    {fill(t.monthAndLabel, { month: m, label: monthLabelForLang(labelForMonth(m), lang) })}
                  </span>
                  <span className={`chip history-status ${paid ? "chip-paid" : "chip-unpaid"}`}>
                    {paid ? t.monthPaid : t.monthUnpaid}
                  </span>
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
