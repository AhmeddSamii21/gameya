import { useState, useEffect, useRef, useCallback } from "react";
import { HashRouter, Routes, Route, useSearchParams } from "react-router-dom";
import {
  subscribeLedger,
  markPaid,
  addMember,
  isPaid,
  formatMoney,
  subscribeAuth,
  signInManager,
  signOutManager,
  ensureSeeded,
  MANAGER_EMAIL,
} from "./data/store";
import {
  Header,
  StampCircle,
  LeaderRow,
  MemberRow,
  BottomButton,
  ShareIcon,
  EyeIcon,
  ErrorBanner,
  DemoBanner,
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

// ---------- Home: "/" ----------

function Home({ state, canEdit, headerProps, onPay, onShareRoot }) {
  const month = state.currentMonth;
  const paidMembers = state.members.filter((m) => isPaid(state, m.id, month));
  const unpaidMembers = state.members.filter((m) => !isPaid(state, m.id, month));
  const receiver = state.members[month - 1];
  const amount = state.monthlyAmount;

  return (
    <div className="page page-home">
      <Header state={state} {...headerProps} />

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
              big={`${paidMembers.length}/${state.members.length}`}
              small="دفعوا"
              tone="paid"
            />
          </div>

          <div className="hairline" />

          <LeaderRow
            label="المبلغ المستحق"
            value={`${formatMoney(state.members.length * amount)} ج`}
          />
          <LeaderRow
            label="اتجمع"
            tone="paid"
            value={`${formatMoney(paidMembers.length * amount)} ج`}
          />
          <LeaderRow
            label="باقي"
            tone="unpaid"
            value={`${formatMoney(unpaidMembers.length * amount)} ج`}
          />
        </section>

        <div className="home-col">
          <div className="section-head">
            <h2 className="section-title">لسه ما دفعش</h2>
            <span className="small-muted">{unpaidMembers.length} أعضاء</span>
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

function Members({ state, canEdit, headerProps, onAdd, onShareMember }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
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
    <div className="page">
      <Header state={state} {...headerProps} />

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

function Schedule({ state, headerProps }) {
  return (
    <div className="page">
      <Header state={state} {...headerProps} />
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
    </div>
  );
}

// ---------- Member view: "/view?m=<memberId>" ----------

function MemberView({ state, needsSetup, loadError, onRetry }) {
  const [params] = useSearchParams();
  const wanted = params.get("m") || "m9";
  const member =
    state.members.find((m) => m.id === wanted) ||
    state.members.find((m) => m.id === "m9") ||
    state.members[0];

  if (!member) return <div className="page"><p>لا يوجد أعضاء</p></div>;

  const month = state.currentMonth;
  const myTurn = state.members.findIndex((m) => m.id === member.id) + 1;
  const total = state.members.length * state.monthlyAmount;
  const paidThisMonth = isPaid(state, member.id, month);
  const turnText =
    myTurn > month
      ? `فاضل ${myTurn - month} شهور`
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
    <div className="page page-view">
      <header className="view-head">
        <h1 className="app-title">دفتر جمعية العيلة</h1>
        <span className="view-badge">
          <EyeIcon />
          عرض فقط
        </span>
      </header>

      {loadError && <ErrorBanner onRetry={onRetry} />}
      {needsSetup && <DemoBanner />}

      <section className="card slip-card">
        <p className="small-muted">ورقة {member.name}</p>
        <h2 className="slip-turn">دورك: شهر {myTurn}</h2>
        <p className="slip-left">{turnText}</p>

        <LeaderRow label="هتستلم" value={`${formatMoney(total)} ج`} />

        <div className="slip-divider" aria-hidden="true">
          <span className="notch notch-start" />
          <span className="notch notch-end" />
        </div>

        <div className="slip-pay-row">
          <p className="slip-pay-text">
            قسط الشهر ده {formatMoney(state.monthlyAmount)} ج
          </p>
          {paidThisMonth ? (
            <StampCircle big="تم الدفع" tone="paid" className="stamp-sm" />
          ) : (
            <StampCircle big="لسه" tone="unpaid" className="stamp-sm" />
          )}
        </div>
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

// ---------- App root ----------

export default function App() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [user, setUser] = useState(null);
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

  // Ledger subscription: the document in Firestore is the source of truth.
  useEffect(() => {
    let unsub;
    try {
      unsub = subscribeLedger(
        (data) => {
          setState(data);
          setLoading(false);
          setLoadError(false);
        },
        () => {
          setLoadError(true);
          setLoading(false);
        },
      );
    } catch {
      setLoadError(true);
      setLoading(false);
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
      if (u && u.email === MANAGER_EMAIL) {
        ensureSeeded().catch(() => showToast(WRITE_ERROR));
      }
    });
    return unsub;
  }, [showToast]);

  const isManager = Boolean(user && user.email === MANAGER_EMAIL);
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
    try {
      await markPaid(id);
      return true;
    } catch {
      showToast(WRITE_ERROR);
      return false;
    }
  }

  async function handleAdd(name) {
    try {
      await addMember(name);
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
    needsSetup: Boolean(state?.needsSetup),
    loadError,
    onRetry: handleRetry,
    authMode,
    onSignIn: handleSignIn,
    onSignOut: handleSignOut,
    onShareRoot: handleShareRoot,
  };

  let content;
  if (!state) {
    content = (
      <div className="page">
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
                canEdit={isManager}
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
                canEdit={isManager}
                headerProps={headerProps}
                onAdd={handleAdd}
                onShareMember={handleShareMember}
              />
            }
          />
          <Route
            path="/schedule"
            element={<Schedule state={state} headerProps={headerProps} />}
          />
          <Route
            path="/view"
            element={
              <MemberView
                state={state}
                needsSetup={Boolean(state.needsSetup)}
                loadError={loadError}
                onRetry={handleRetry}
              />
            }
          />
          <Route
            path="*"
            element={
              <Home
                state={state}
                canEdit={isManager}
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
