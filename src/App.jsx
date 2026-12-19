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
import { arabicCount } from "./arabic";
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
} from "./components";

const WRITE_ERROR = "حصلت مشكلة، المحاولة ما اتحفظتش";

function rootLink() {
  return window.location.origin + window.location.pathname;
}

function memberLink(memberId) {
  return rootLink() + "#/view?m=" + memberId;
}

// Share with the native sheet when available, otherwise copy the link
// and confirm with a toast.
async function shareOrCopy(url, toastText, showToast) {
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
    showToast(WRITE_ERROR);
  }
}

const THEME_OPTIONS = [
  { value: "light", label: "فاتح" },
  { value: "dark", label: "ليلي" },
  { value: "system", label: "حسب الجهاز" },
];

function ThemeSettingsSection({ themePreference, onThemePreferenceChange }) {
  return (
    <section className="card settings-card">
      <h3 className="settings-section-title">المظهر</h3>
      <div className="theme-options" role="group" aria-label="المظهر">
        {THEME_OPTIONS.map((option) => {
          const active = themePreference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              className={"theme-pill" + (active ? " active" : "")}
              aria-pressed={active}
              aria-label={`المظهر ${option.label}`}
              onClick={() => onThemePreferenceChange(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function OfflineBanner({ online, fromCache }) {
  if (online && !fromCache) return null;
  return (
    <div className="offline-banner" role="status">
      {!online ? "أنت أوفلاين — دي آخر نسخة من الدفتر" : "بنحدّث الدفتر.."}
    </div>
  );
}

// ---------- Home: "/" ----------

function Home({ state, canEdit, headerProps, onPay, onShareRoot, online, fromCache }) {
  const location = useLocation();
  const month = state.currentMonth;
  const paidMembers = state.members.filter((m) => isPaid(state, m.id, month));
  const unpaidMembers = state.members.filter((m) => !isPaid(state, m.id, month));
  const receiver = state.members[month - 1];
  const amount = state.monthlyAmount;
  const info = dueInfo(state);

  // Count-up animations
  const paidCount = useCountUp(paidMembers.length);
  const totalAmount = useCountUp(state.members.length * amount);
  const collectedAmount = useCountUp(paidMembers.length * amount);
  const remainingAmount = useCountUp(unpaidMembers.length * amount);

  return (
    <div className="page page-home page-enter" key={location.pathname}>
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} />

      <div className="home-grid">
        <section className="card">
          <div className="receiver-top">
            <div>
              <p className="small-muted">
                صفحة الشهر {month} · {state.currentMonthLabel}
              </p>
              <p className="receiver-label">المستلم</p>
              <h2 className="receiver-name">{receiver ? receiver.name : "—"}</h2>
            </div>
            <StampCircle
              big={`${paidCount}/${state.members.length}`}
              small="دفعوا"
              tone="paid"
            />
          </div>

          <div className="hairline" />

          <LeaderRow
            label="المبلغ المستحق"
            value={`${formatMoney(totalAmount)} ج`}
          />
          <LeaderRow
            label="اتجمع"
            tone="paid"
            value={`${formatMoney(collectedAmount)} ج`}
          />
          <LeaderRow
            label="باقي"
            tone="unpaid"
            value={`${formatMoney(remainingAmount)} ج`}
          />
          
          {/* Progress bar */}
          <div className="progress-track" role="progressbar" 
               aria-valuenow={paidCount} 
               aria-valuemin={0} 
               aria-valuemax={state.members.length}
               aria-label="نسبة اللي دفعوا">
            <div className="progress-fill" 
                 style={{ width: `${(paidCount / state.members.length) * 100}%` }} />
          </div>

          {info && <p className="small-muted">{info.label}</p>}
        </section>

        <div className="home-col">
          <div className="section-head">
            <h2 className="section-title">لسه ما دفعش</h2>
            <span className="small-muted">{arabicCount(unpaidMembers.length, { one: "عضو", two: "عضوين", few: "أعضاء", many: "عضو" })}</span>
          </div>

          <section className="card card-list">
            {unpaidMembers.length === 0 ? (
              <p className="empty-text">الكل دفع الشهر ده</p>
            ) : (
              unpaidMembers.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  amountLabel={`${formatMoney(amount)} ج`}
                  onPay={onPay}
                  canEdit={canEdit}
                  info={info}
                  remindText={buildReminderText(state, member, info, memberLink(member.id))}
                />
              ))
            )}
          </section>
        </div>
      </div>

      <BottomButton
        label="ابعت الدفتر للأعضاء"
        icon={<ShareIcon />}
        onClick={onShareRoot}
      />
    </div>
  );
}

// ---------- Members: "/members" ----------

function Members({ state, canEdit, headerProps, onAdd, onShareMember, online, fromCache }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const location = useLocation();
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

  return (
    <div className="page page-enter" key={location.pathname}>
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} />

      <div className="chips">
        <span className="chip chip-paid">{paidCount} دفعوا</span>
        <span className="chip chip-unpaid">{unpaidCount} لسه</span>
      </div>

      <section className="card card-table">
        <div className="table-head table-row" aria-hidden="true">
          <span>#</span>
          <span>العضو</span>
          <span>الدور</span>
          <span>الشهر ده</span>
          <span />
        </div>
        {state.members.map((member, index) => {
          const role =
            index + 1 < month ? "استلم" : index + 1 === month ? "الحالي" : `شهر ${index + 1}`;
          const paid = isPaid(state, member.id, month);
          return (
            <div
              key={member.id}
              className={"table-row body-row" + (index + 1 === month ? " row-current" : "")}
            >
              <span className="num">{index + 1}</span>
              <span className="t-name">{member.name}</span>
              <span className="t-role">{role}</span>
              <span className={paid ? "status-paid" : "status-unpaid"}>
                {paid ? "دفع" : "لسه"}
              </span>
              <button
                type="button"
                className="share-row-btn"
                aria-label={`مشاركة لينك ${member.name}`}
                onClick={() => onShareMember(member)}
              >
                <ShareIcon />
              </button>
            </div>
          );
        })}
      </section>

      {open && canEdit && (
        <form className="card add-form" onSubmit={submit}>
          <label className="add-label" htmlFor="new-member-name">
            اسم العضو الجديد
          </label>
          <input
            id="new-member-name"
            className="add-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اكتب الاسم"
            autoFocus
          />
          <div className="add-actions">
            <button type="submit" className="primary-btn">
              إضافة
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                setOpen(false);
                setName("");
              }}
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {canEdit && <BottomButton label="إضافة عضو" onClick={() => setOpen(true)} />}
    </div>
  );
}

// ---------- Schedule: "/schedule" ----------

function Schedule({ state, canEdit, headerProps, onSetPaidForMonth, online, fromCache }) {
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
      <OfflineBanner online={online} fromCache={fromCache} />
      <section className="card card-list schedule-card">
        {state.members.map((member, index) => (
          <div
            key={member.id}
            className={"schedule-row" + (index + 1 === state.currentMonth ? " row-current" : "")}
          >
            <span className="schedule-month">شهر {index + 1}</span>
            <span className="leader-dots" aria-hidden="true" />
            <span className="schedule-name">{member.name}</span>
          </div>
        ))}
      </section>

      <section className="history-section">
        <h2 className="section-title history-section-title">
          سجل الشهور اللي فاتت
        </h2>
        {state.currentMonth <= 1 ? (
          <p className="small-muted history-empty">لسه مفيش شهور فاتت</p>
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
                      شهر {month} · {pastMonthLabel(month)}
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
                  <span className="history-sub">المستلم: {receiver}</span>
                  <span className="history-summary">
                    {paidCount}/{state.members.length} دفعوا · اتجمع{" "}
                    {formatMoney(collected)} ج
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
                                aria-label={`تبديل حالة دفع ${member.name}`}
                                disabled={busyKey === key}
                                onClick={() =>
                                  toggleHistoryPaid(month, member)
                                }
                              >
                                {paid ? "دفع" : "لسه"}
                              </button>
                            ) : (
                              <span
                                className={
                                  paid
                                    ? "chip chip-paid history-status"
                                    : "chip chip-unpaid history-status"
                                }
                              >
                                {paid ? "دفع" : "لسه"}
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

function MemberView({ state, needsSetup, loadError, onRetry, online, fromCache }) {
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
          <h1 className="app-title">{state.name || "دفتر جمعية العيلة"}</h1>
          <span className="view-badge">
            <EyeIcon />
            عرض فقط
          </span>
        </header>
        <OfflineBanner online={online} fromCache={fromCache} />
        <section className="card slip-card">
          <h2 className="slip-turn">اللينك ده مش شغال</h2>
          <p>اطلب لينكك من المدير</p>
        </section>
      </div>
    );
  }

  const month = state.currentMonth;
  const myTurn = state.members.findIndex((m) => m.id === member.id) + 1;
  const paidThisMonth = isPaid(state, member.id, month);
  const info = dueInfo(state);
  const turnText =
    myTurn > month
      ? `فاضل ${arabicCount(myTurn - month, { one: "شهر", two: "شهرين", few: "شهور", many: "شهر" })}`
      : myTurn === month
        ? "دورك الشهر ده"
        : "استلمت خلاص";
  const updated = new Date(state.lastUpdated).toLocaleString("ar-EG-u-nu-latn", {
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="page page-view page-enter" key={location.pathname}>
      <header className="view-head">
        <h1 className="app-title">{state.name || "دفتر جمعية العيلة"}</h1>
        <span className="view-badge">
          <EyeIcon />
          عرض فقط
        </span>
      </header>

      <OfflineBanner online={online} fromCache={fromCache} />
      {loadError && <ErrorBanner onRetry={onRetry} />}
      {needsSetup && <DemoBanner />}

      <section className="card slip-card">
        <p className="small-muted">ورقة {member.name}</p>
        <h2 className="slip-turn">دورك: شهر {myTurn}</h2>
        <p className="slip-left">{turnText}</p>

        <LeaderRow label="هتستلم" value={`${formatMoney(receiveAmount)} ج`} />

        <div className="slip-divider" aria-hidden="true">
          <span className="notch notch-start" />
          <span className="notch notch-end" />
        </div>

        <div className="slip-pay-row">
          <p className="slip-pay-text">
            قسط الشهر ده {formatMoney(state.monthlyAmount)} ج
          </p>
          {paidThisMonth ? (
            <>
              <StampCircle big="تم الدفع" tone="paid" className="stamp-sm" />
              <span className="member-stamp">تم الدفع ✓</span>
            </>
          ) : (
            <StampCircle big="لسه" tone="unpaid" className="stamp-sm" />
          )}
        </div>
        {!paidThisMonth && info && (
          <p className={`small-muted note-${info.tone}`} style={{ marginTop: 8 }}>
            {info.text}
          </p>
        )}
      </section>

      <section className="card roles-card">
        <h2 className="roles-title">ترتيب الأدوار</h2>
        {state.members.map((m, index) => {
          const isYou = m.id === member.id;
          const isCurrent = index + 1 === month;
          const cls = isYou ? "role-row-you" : isCurrent ? "role-row-current" : "";
          return (
            <div key={m.id} className={`role-row ${cls}`}>
              <span>
                شهر {index + 1} · {m.name}
                {isYou ? " (أنت)" : ""}
              </span>
              <span className="leader-dots" aria-hidden="true" />
              <span className="num">{index + 1}</span>
            </div>
          );
        })}
      </section>

      <p className="updated-text">آخر تحديث من المدير: {updated}</p>
    </div>
  );
}

// ---------- Settings: "/settings" (manager only) ----------

// Centered confirmation dialog. Focus starts on the cancel button and
// Escape (or clicking the overlay) closes it.
function Modal({ title, children, onClose, onConfirm, confirmLabel, confirmVariant = "primary", busy = false }) {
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
            إلغاء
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
function SettingsDataForm({ state, onSave, canEdit }) {
  const ledgerName = state.name || "دفتر جمعية العيلة";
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
      setName(state.name || "دفتر جمعية العيلة");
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
    if (!cleanName) nextErrors.name = "اكتب اسم الدفتر";
    const amountValue = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(amountValue) || amountValue < 1) {
      nextErrors.amount = "المبلغ لازم يكون 1 جنيه على الأقل";
    }
    const monthValue = Number(monthNum);
    if (
      monthNum.trim() === "" ||
      !Number.isInteger(monthValue) ||
      monthValue < 1 ||
      monthValue > state.members.length
    ) {
      nextErrors.monthNum = `رقم الشهر لازم يكون بين 1 و ${state.members.length}`;
    }
    if (!ARABIC_MONTHS.includes(monthLabel)) {
      nextErrors.monthLabel = "اختار اسم الشهر من القايمة";
    }
    let dueDayValue = null;
    let dueDateValue = null;
    if (dueMode === "fixed") {
      dueDayValue = Number(dueDay);
      if (!Number.isInteger(dueDayValue) || dueDayValue < 1 || dueDayValue > 31) {
        nextErrors.dueDay = "يوم الاستحقاق لازم يكون من 1 لـ 31";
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
        nextErrors.dueDate = "اختار تاريخ الاستحقاق";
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
        <label htmlFor="settings-name">اسم الدفتر</label>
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
        <label htmlFor="settings-amount">المبلغ الشهري (ج)</label>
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
        <label htmlFor="settings-month-num">رقم الشهر الحالي</label>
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
        <label htmlFor="settings-month-label">اسم الشهر الحالي</label>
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
              {monthName}
            </option>
          ))}
        </select>
        {errors.monthLabel && (
          <p className="field-error" id="settings-month-label-error">{errors.monthLabel}</p>
        )}
      </div>

      <div className="settings-field">
        <label htmlFor="settings-due-mode">ميعاد الاستحقاق</label>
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
          <option value="none">بدون تاريخ</option>
          <option value="fixed">يوم ثابت كل شهر</option>
          <option value="date">تاريخ محدد للشهر ده</option>
        </select>
      </div>

      {dueMode === "fixed" && (
        <div className="settings-field">
          <label htmlFor="settings-due-day">يوم ثابت كل شهر</label>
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
                يوم {day}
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
          <label htmlFor="settings-due-date">تاريخ محدد للشهر ده</label>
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
        حفظ البيانات
      </button>
    </form>
  );
}

// Section 3: one editable row per member. Renaming saves on blur/Enter.
function MemberSettingsRow({ member, index, count, onRename, onMove, onDeleteRequest, canEdit }) {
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
        aria-label={`تعديل اسم ${member.name}`}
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
        aria-label={`قدّم ${member.name}`}
        disabled={index === 0 || busy || !canEdit}
        onClick={() => move("up")}
      >
        <ArrowUpIcon />
      </button>
      <button
        type="button"
        className="arrow-btn"
        aria-label={`أخّر ${member.name}`}
        disabled={index === count - 1 || busy || !canEdit}
        onClick={() => move("down")}
      >
        <ArrowDownIcon />
      </button>
      <button
        type="button"
        className="delete-icon-btn"
        aria-label={`حذف ${member.name}`}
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
        <OfflineBanner online={online} fromCache={fromCache} />
        <div className="loading-wrap" aria-busy="true">
          <div className="spinner" aria-hidden="true" />
          <p className="loading-text">بنجهز الدفتر...</p>
        </div>
        <ThemeSettingsSection
          themePreference={themePreference}
          onThemePreferenceChange={onThemePreferenceChange}
        />
      </div>
    );
  }

  if (!isManager) {
    return (
      <div className="page page-settings page-enter" key={location.pathname}>
        <Header state={state} {...headerProps} />
        <OfflineBanner online={online} fromCache={fromCache} />
        <h2 className="settings-title">إعدادات المدير</h2>
        <ThemeSettingsSection
          themePreference={themePreference}
          onThemePreferenceChange={onThemePreferenceChange}
        />
        <section className="card settings-gate">
          <p className="settings-gate-text">الصفحة دي للمدير بس</p>
          <button type="button" className="primary-btn settings-gate-btn" onClick={onSignIn}>
            دخول المدير
          </button>
          <Link className="settings-home-link" to="/">
            رجوع للصفحة الرئيسية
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
    if (ok) showToast(`اتحذف ${target.name}`);
  }

  async function confirmAdvance() {
    if (modalBusy || !canEdit) return;
    setModalBusy(true);
    const result = await onAdvanceMonth();
    setModalBusy(false);
    if (result) {
      setShowAdvance(false);
      showToast(`بدأنا شهر ${result.currentMonthLabel}`);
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
      showToast("اتصفّر الدفتر، بدأنا من شهر 1");
      navigate("/");
    }
  }

  return (
    <div className="page page-settings">
      <Header state={state} {...headerProps} />
      <OfflineBanner online={online} fromCache={fromCache} />
      <h2 className="settings-title">إعدادات المدير</h2>

      <ThemeSettingsSection
        themePreference={themePreference}
        onThemePreferenceChange={onThemePreferenceChange}
      />

      <div className="settings-grid">
        <section className="card settings-card settings-area-data">
          <h3 className="settings-section-title">بيانات الجمعية</h3>
          <SettingsDataForm state={state} onSave={onUpdateSettings} canEdit={canEdit} />
        </section>

        <section className="card settings-card settings-area-members">
          <h3 className="settings-section-title">الأعضاء وترتيب الأدوار</h3>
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
              />
            ))}
          </div>
          {state.members.length <= 2 && (
            <p className="settings-note">لازم يفضل على الأقل عضوين في الجمعية</p>
          )}
        </section>

        <section className="card settings-card settings-area-pay">
          <h3 className="settings-section-title">دفع الشهر ده</h3>
          <p className="small-muted" style={{ margin: "0 0 8px" }}>
            شهر {month} · {state.currentMonthLabel}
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
                      aria-label={`تبديل حالة دفع ${member.name}`}
                      disabled={payBusy.has(member.id)}
                      onClick={() => togglePaid(member)}
                    >
                      {paid ? "دفع" : "لسه"}
                    </button>
                  ) : (
                    <span
                      className={
                        paid
                          ? "chip chip-paid history-status"
                          : "chip chip-unpaid history-status"
                      }
                    >
                      {paid ? "دفع" : "لسه"}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="card settings-card settings-area-advance">
          <h3 className="settings-section-title">الشهر اللي بعده</h3>
          {isLastMonth ? (
            <p className="last-month-note">دي آخر شهر في الجمعية</p>
          ) : (
            <button
              type="button"
              className="primary-btn settings-action-btn"
              disabled={!canEdit}
              onClick={() => setShowAdvance(true)}
            >
              إنهاء الشهر والانتقال للشهر اللي بعده
            </button>
          )}
        </section>

        <section className="card settings-card settings-area-reset">
          <h3 className="settings-section-title danger-zone-title">إعادة التهيئة</h3>
          <button
            type="button"
            className="danger-outline-btn"
            disabled={!canEdit}
            onClick={openReset}
          >
            تصفير الدفتر وبدء جمعية جديدة
          </button>
        </section>
      </div>

      {memberToDelete && (
        <Modal
          title={`حذف ${memberToDelete.name} من الجمعية؟`}
          onClose={() => setMemberToDelete(null)}
          onConfirm={confirmDelete}
          confirmLabel="حذف"
          confirmVariant="danger"
          busy={modalBusy}
        >
          <p className="modal-text">هيتشال من الجمعية، وهيتمسح من كل مدفوعات الشهور.</p>
        </Modal>
      )}

      {showAdvance && (
        <Modal
          title="إنهاء الشهر الحالي؟"
          onClose={() => setShowAdvance(false)}
          onConfirm={confirmAdvance}
          confirmLabel="بدء الشهر اللي بعده"
          busy={modalBusy}
        >
          <div>
            <LeaderRow
              label="الشهر الحالي"
              value={`شهر ${month} · ${state.currentMonthLabel}`}
            />
            <LeaderRow label="المستلم" value={currentReceiver ? currentReceiver.name : "—"} />
            <LeaderRow
              label="الشهر اللي بعده"
              value={`شهر ${month + 1} · ${nextLabel}`}
            />
            <LeaderRow
              label="المستلم اللي بعده"
              value={nextReceiver ? nextReceiver.name : "—"}
            />
          </div>
        </Modal>
      )}

      {showReset && (
        <Modal
          title="تصفير الدفتر؟"
          onClose={() => setShowReset(false)}
          onConfirm={confirmReset}
          confirmLabel="تصفير وبدء من جديد"
          confirmVariant="danger"
          busy={modalBusy}
        >
          <p className="modal-text">لما تأكد، اللي هيحصل بالظبط:</p>
          <ul className="modal-list">
            <li>هتتمسح كل المدفوعات المسجلة</li>
            <li>هنرجع لشهر 1 من جديد</li>
            <li>هتتمسح ملاحظات حالة الأعضاء</li>
            <li>الأعضاء وترتيب الأدوار والمبلغ واسم الدفتر هيفضلوا زي ما هما</li>
          </ul>
          <div className="settings-field" style={{ marginBottom: 0 }}>
            <label htmlFor="reset-start-label">شهر بداية الجمعية الجديدة</label>
            <select
              id="reset-start-label"
              className="settings-input"
              value={resetLabel}
              disabled={modalBusy || !canEdit}
              onChange={(e) => setResetLabel(e.target.value)}
            >
              {ARABIC_MONTHS.map((monthName) => (
                <option key={monthName} value={monthName}>
                  {monthName}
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

  // Set document.title to match the ledger name
  useEffect(() => {
    if (state) {
      document.title = state.name || "دفتر جمعية العيلة";
    }
  }, [state]);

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
        ensureSeeded().catch(() => showToast(WRITE_ERROR));
      }
    });
    return unsub;
  }, [showToast]);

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
      showToast("حصلت مشكلة، حاول تاني");
    }
  }

  async function handleSignOut() {
    try {
      await signOutManager();
    } catch {
      showToast("حصلت مشكلة، حاول تاني");
    }
  }

  async function handlePay(id) {
    if (!canEdit) return false;
    try {
      await markPaid(id);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleAdd(name) {
    if (!canEdit) return false;
    try {
      await addMember(name);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleUpdateSettings(data) {
    if (!canEdit) return false;
    try {
      await updateSettings(data);
      showToast("اتحفظت البيانات");
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleRenameMember(id, name) {
    if (!canEdit) return false;
    try {
      await renameMember(id, name);
      showToast("اتحفظ الاسم");
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleMoveMember(id, direction) {
    if (!canEdit) return false;
    try {
      await moveMember(id, direction);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleDeleteMember(id) {
    if (!canEdit) return false;
    try {
      await deleteMember(id);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleSetPaid(id, paid) {
    if (!canEdit) return false;
    try {
      await setPaid(id, paid);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleSetPaidForMonth(month, memberId, paid) {
    if (!canEdit) return false;
    try {
      await setPaidForMonth(month, memberId, paid);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleAdvanceMonth() {
    if (!canEdit) return null;
    try {
      return await advanceMonth();
    } catch {
      showToast(WRITE_ERROR);
      return null;
    }
  }

  async function handleResetLedger(startLabel) {
    if (!canEdit) return false;
    try {
      await resetLedger(startLabel);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  function handleShareRoot() {
    shareOrCopy(rootLink(), "اتنسخ لينك الدفتر", showToast);
  }

  function handleShareMember(member) {
    shareOrCopy(memberLink(member.id), `اتنسخ لينك ${member.name}`, showToast);
  }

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
  };

  let content;
  if (!state) {
    content = (
      <div className="page page-enter" key="loading">
        {loadError ? (
          <div className="loading-wrap">
            <ErrorBanner onRetry={handleRetry} />
          </div>
        ) : (
          <div className="loading-wrap" aria-busy={loading}>
            <div className="spinner" aria-hidden="true" />
            <p className="loading-text">بنجهز الدفتر...</p>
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
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
