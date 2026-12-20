import { useState, useEffect, useRef, useCallback } from "react";
import {
  HashRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import {
  subscribeLedger,
  markPaid,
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
  formatMoney,
  loadCachedLedger,
  subscribeAuth,
  signInManager,
  signOutManager,
  ensureSeeded,
  MANAGER_EMAIL,
} from "./data/store";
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
  StatsCard,
  MemberProfile,
} from "./components";

function rootLink() {
  return window.location.origin + window.location.pathname;
}

function memberLink(memberId) {
  return rootLink() + "#/view?m=" + memberId;
}

// Share with the native sheet when available, otherwise copy the link
// and confirm with a toast.
async function shareOrCopy(url, toastText, showToast, writeErrorText) {
  if (navigator.share) {
    try {
      await navigator.share({ url });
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
    document.execCommand("copy");
    document.body.removeChild(ta);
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

// ---------- Home: "/" ----------

function Home({ state, canEdit, headerProps, onPay, onShareRoot, online, fromCache, lang, t, installCard }) {
  const location = useLocation();
  const month = state.currentMonth;
  const receiver = state.members[month - 1];
  const amount = state.monthlyAmount;
  const info = dueInfo(state, lang);
  const amountLabel = (value) => `${formatMoney(value)} ${t.currencyUnit}`;

  // Count-up animations
  const paidCount = useCountUp(state.members.filter((m) => isPaid(state, m.id, month)).length);
  const totalAmount = useCountUp(state.members.length * amount);
  const collectedAmount = useCountUp(state.members.filter((m) => isPaid(state, m.id, month)).length * amount);
  const remainingAmount = useCountUp((state.members.length - state.members.filter((m) => isPaid(state, m.id, month)).length) * amount);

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

      <StatsCard state={state} t={t} />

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

          {/* Progress bar */}
          <div className="progress-track" role="progressbar"
               aria-valuenow={paidCount}
               aria-valuemin={0}
               aria-valuemax={state.members.length}
               aria-label={t.progressAria}>
            <div className="progress-fill"
                 style={{ width: `${(paidCount / state.members.length) * 100}%` }} />
          </div>

          {info && <p className="small-muted">{info.label}</p>}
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
                  amountLabel={amountLabel(amount)}
                  onPay={onPay}
                  canEdit={canEdit}
                  info={info}
                  remindText={buildReminderText(state, member, info, memberLink(member.id), lang)}
                  t={t}
                />
              ))
            )}
          </section>
        </div>
      </div>

      <BottomButton
        label={t.sendLedgerToMembers}
        icon={<ShareIcon />}
        onClick={onShareRoot}
      />
    </div>
  );
}

// ---------- Members: "/members" ----------

function Members({ state, canEdit, headerProps, onAdd, onShareMember, online, fromCache, t }) {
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
            const openProfile = () => navigate(`/member?id=${member.id}`);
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
                <span className="t-name">{member.name}</span>
                <span className="t-role">{role}</span>
                <span className={paid ? "status-paid" : "status-unpaid"}>
                  {paid ? t.statusPaid : t.statusPending}
                </span>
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

// ---------- Schedule: "/schedule" ----------

function Schedule({ state, canEdit, headerProps, onSetPaidForMonth, online, fromCache, lang, t }) {
  const location = useLocation();
  const [openMonth, setOpenMonth] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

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
      await onSetPaidForMonth(
        month,
        member.id,
        !isPaid(state, member.id, month),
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
      <section className="card card-list schedule-card">
        {state.members.map((member, index) => (
          <div
            key={member.id}
            className={"schedule-row" + (index + 1 === state.currentMonth ? " row-current" : "")}
          >
            <span className="schedule-month">{fill(t.monthOf, { n: index + 1 })}</span>
            <span className="leader-dots" aria-hidden="true" />
            <span className="schedule-name">{member.name}</span>
          </div>
        ))}
      </section>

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
            const collected = paidCount * state.monthlyAmount;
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
                      currency: t.currencyUnit,
                    })}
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
                        const key = `${month}:${member.id}`;
                        return (
                          <div key={member.id} className="history-row">
                            <span className="history-name">{member.name}</span>
                            {canEdit ? (
                              <button
                                type="button"
                                className={`pay-toggle-btn ${paid ? "toggle-paid" : "toggle-unpaid"}`}
                                aria-pressed={paid}
                                aria-label={fill(t.togglePaymentAria, { name: member.name })}
                                disabled={busyKey === key}
                                onClick={() =>
                                  toggleHistoryPaid(month, member)
                                }
                              >
                                {paid ? t.statusPaid : t.statusPending}
                              </button>
                            ) : (
                              <span
                                className={
                                  paid
                                    ? "chip chip-paid history-status"
                                    : "chip chip-unpaid history-status"
                                }
                              >
                                {paid ? t.statusPaid : t.statusPending}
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

function MemberView({ state, needsSetup, loadError, onRetry, online, fromCache, lang, t }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const wanted = params.get("m");
  const member = wanted ? state.members.find((m) => m.id === wanted) : null;
  const total = state.members.length * state.monthlyAmount;
  const receiveAmount = useCountUp(total);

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

      <section className="card slip-card">
        <p className="small-muted">{fill(t.memberSlipLabel, { name: member.name })}</p>
        <h2 className="slip-turn">{fill(t.yourTurnMonth, { n: myTurn })}</h2>
        <p className="slip-left">{turnText}</p>

        <LeaderRow
          label={t.youWillReceive}
          value={`${formatMoney(receiveAmount)} ${t.currencyUnit}`}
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

      <p className="updated-text">{fill(t.lastUpdatedByManager, { date: updated })}</p>
    </div>
  );
}

// ---------- Settings: "/settings" (manager only) ----------

// Centered confirmation dialog. Focus starts on the cancel button and
// Escape (or clicking the overlay) closes it.
function Modal({ title, children, onClose, onConfirm, confirmLabel, confirmVariant = "primary", busy = false, t }) {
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
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Section 2: ledger basics, saved together with one button.
function SettingsDataForm({ state, onSave, canEdit, lang, t }) {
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
        <label htmlFor="settings-amount">{t.monthlyAmountLabel}</label>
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

      <button type="submit" className="primary-btn settings-save-btn" disabled={saving || !canEdit}>
        {t.saveData}
      </button>
    </form>
  );
}

// Section 3: one editable row per member. Renaming saves on blur/Enter.
function MemberSettingsRow({ member, index, count, onRename, onMove, onDeleteRequest, canEdit, t }) {
  const [value, setValue] = useState(member.name);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [prevName, setPrevName] = useState(member.name);
  if (member.name !== prevName) {
    setPrevName(member.name);
    if (!dirty) setValue(member.name);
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
        className="delete-icon-btn"
        aria-label={fill(t.deleteMemberAria, { name: member.name })}
        disabled={count <= 2 || !canEdit}
        onClick={() => onDeleteRequest(member)}
      >
        <TrashIcon />
      </button>
    </div>
  );
}

function Settings({
  state,
  isManager,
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
  onAdvanceMonth,
  onResetLedger,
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
  const [payBusy, setPayBusy] = useState(() => new Set());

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

  if (!isManager) {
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
          <p className="settings-gate-text">{t.managerOnlyText}</p>
          <button type="button" className="primary-btn settings-gate-btn" onClick={onSignIn}>
            {t.signInManager}
          </button>
          <Link className="settings-home-link" to="/">
            {t.backToHome}
          </Link>
        </section>
      </div>
    );
  }

  async function togglePaid(member) {
    if (!canEdit || payBusy.has(member.id)) return;
    setPayBusy((prev) => new Set(prev).add(member.id));
    await onSetPaid(member.id, !isPaid(state, member.id, month));
    setPayBusy((prev) => {
      const next = new Set(prev);
      next.delete(member.id);
      return next;
    });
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
      navigate("/");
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
      navigate("/");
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
        <section className="card settings-card settings-area-data">
          <h3 className="settings-section-title">{t.ledgerDetailsTitle}</h3>
          <SettingsDataForm state={state} onSave={onUpdateSettings} canEdit={canEdit} lang={lang} t={t} />
        </section>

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
              return (
                <div key={member.id} className="paid-setting-row">
                  <span className="paid-setting-name">{member.name}</span>
                  {canEdit ? (
                    <button
                      type="button"
                      className={`pay-toggle-btn ${paid ? "toggle-paid" : "toggle-unpaid"}`}
                      aria-pressed={paid}
                      aria-label={fill(t.togglePaymentAria, { name: member.name })}
                      disabled={payBusy.has(member.id)}
                      onClick={() => togglePaid(member)}
                    >
                      {paid ? t.statusPaid : t.statusPending}
                    </button>
                  ) : (
                    <span
                      className={
                        paid
                          ? "chip chip-paid history-status"
                          : "chip chip-unpaid history-status"
                      }
                    >
                      {paid ? t.statusPaid : t.statusPending}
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
            disabled={!canEdit}
            onClick={openReset}
          >
            {t.resetLedgerButton}
          </button>
        </section>

        <BackupSection
          canEdit={canEdit}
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
              return restoreLedger(backup.ledger);
            }
            return false;
          }}
        />
      </div>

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

// ---------- App root ----------

export default function App() {
  const theme = useTheme();
  const [cachedLedger] = useState(() => loadCachedLedger());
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

  // Ledger subscription: the document in Firestore is the source of truth.
  useEffect(() => {
    function showCachedOrError() {
      const cached = loadCachedLedger();
      if (!cached) {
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
          // Never replace a cached real ledger with the demo seed.
          if (data.needsSetup && loadCachedLedger()) {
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
      );
    } catch {
      showCachedOrError();
    }
    return () => {
      if (unsub) unsub();
    };
  }, [retryNonce]);

  function handleRetry() {
    setLoading(true);
    setLoadError(false);
    setRetryNonce((n) => n + 1);
  }

  // Manager auth.
  useEffect(() => {
    const unsub = subscribeAuth((u) => {
      setUser(u || null);
      setAuthReady(true);
      if (u && u.email === MANAGER_EMAIL) {
        ensureSeeded().catch(() => showToast(t.writeError));
      }
    });
    return unsub;
  }, [showToast, t]);

  const isManager = Boolean(user && user.email === MANAGER_EMAIL);
  const canEdit = isManager && online && !fromCache;
  const authMode = !user ? "out" : isManager ? "manager" : "other";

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

  async function handlePay(id) {
    if (!canEdit) return false;
    try {
      await markPaid(id);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAdd(name) {
    if (!canEdit) return false;
    try {
      await addMember(name);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleUpdateSettings(data) {
    if (!canEdit) return false;
    try {
      await updateSettings(data);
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
      await renameMember(id, name);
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
      await moveMember(id, direction);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleDeleteMember(id) {
    if (!canEdit) return false;
    try {
      await deleteMember(id);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetPaid(id, paid) {
    if (!canEdit) return false;
    try {
      await setPaid(id, paid);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleSetPaidForMonth(month, memberId, paid) {
    if (!canEdit) return false;
    try {
      await setPaidForMonth(month, memberId, paid);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  async function handleAdvanceMonth() {
    if (!canEdit) return null;
    try {
      return await advanceMonth();
    } catch {
      showToast(t.writeError);
      return null;
    }
  }

  async function handleResetLedger(startLabel) {
    if (!canEdit) return false;
    try {
      await resetLedger(startLabel);
      return true;
    } catch {
      showToast(t.writeError);
      return false;
    }
  }

  function handleShareRoot() {
    shareOrCopy(rootLink(), t.copyLedgerLink, showToast, t.writeError);
  }

  function handleShareMember(member) {
    shareOrCopy(
      memberLink(member.id),
      fill(t.copyMemberLink, { name: member.name }),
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
    onSignIn: handleSignIn,
    onSignOut: handleSignOut,
    onShareRoot: handleShareRoot,
    effectiveTheme: theme.effectiveTheme,
    onToggleTheme: theme.toggleTheme,
    lang,
    t,
    onToggleLang: toggleLang,
  };

  let content;
  if (!state) {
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
                onPay={handlePay}
                onShareRoot={handleShareRoot}
                lang={lang}
                t={t}
                installCard={installCard}
              />
            }
          />
          <Route
            path="/members"
            element={
              <Members
                state={state}
                canEdit={canEdit}
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onAdd={handleAdd}
                onShareMember={handleShareMember}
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
                online={online}
                fromCache={fromCache}
                headerProps={headerProps}
                onSetPaidForMonth={handleSetPaidForMonth}
                lang={lang}
                t={t}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <Settings
                state={state}
                isManager={isManager}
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
                onAdvanceMonth={handleAdvanceMonth}
                onResetLedger={handleResetLedger}
                themePreference={theme.preference}
                onThemePreferenceChange={theme.setPreference}
                lang={lang}
                t={t}
                onLangChange={setLang}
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
                onPay={handlePay}
                onShareRoot={handleShareRoot}
                lang={lang}
                t={t}
                installCard={installCard}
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
