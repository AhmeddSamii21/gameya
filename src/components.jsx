import { NavLink } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { fill, countWords } from "./i18n";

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
