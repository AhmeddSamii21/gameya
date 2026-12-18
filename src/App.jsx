import { useState } from "react";
import { HashRouter, Routes, Route, useNavigate, useSearchParams } from "react-router-dom";
import { getState, markPaid, addMember, isPaid, formatMoney } from "./data/store";
import {
  Header,
  StampCircle,
  LeaderRow,
  MemberRow,
  BottomButton,
  ShareIcon,
  EyeIcon,
} from "./components";

// ---------- Home: "/" ----------

function Home({ state, onPay }) {
  const navigate = useNavigate();
  const month = state.currentMonth;
  const paidMembers = state.members.filter((m) => isPaid(state, m.id, month));
  const unpaidMembers = state.members.filter((m) => !isPaid(state, m.id, month));
  const receiver = state.members[month - 1];
  const amount = state.monthlyAmount;

  return (
    <div className="page page-home">
      <Header state={state} />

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
                />
              ))
            )}
          </section>
        </div>
      </div>

      <BottomButton
        label="ابعت الدفتر للأعضاء"
        icon={<ShareIcon />}
        onClick={() => navigate("/view")}
      />
    </div>
  );
}

// ---------- Members: "/members" ----------

function Members({ state, onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const month = state.currentMonth;
  const paidCount = state.members.filter((m) => isPaid(state, m.id, month)).length;
  const unpaidCount = state.members.length - paidCount;

  function submit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    onAdd(name);
    setName("");
    setOpen(false);
  }

  return (
    <div className="page">
      <Header state={state} />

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
            </div>
          );
        })}
      </section>

      {open && (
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

      <BottomButton label="إضافة عضو" onClick={() => setOpen(true)} />
    </div>
  );
}

// ---------- Schedule: "/schedule" ----------

function Schedule({ state }) {
  return (
    <div className="page">
      <Header state={state} />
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

function MemberView({ state }) {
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
  const [state, setState] = useState(() => getState());

  function handlePay(id) {
    setState(markPaid(id));
  }

  function handleAdd(name) {
    setState(addMember(name));
  }

  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<Home state={state} onPay={handlePay} />} />
        <Route path="/members" element={<Members state={state} onAdd={handleAdd} />} />
        <Route path="/schedule" element={<Schedule state={state} />} />
        <Route path="/view" element={<MemberView state={state} />} />
        <Route path="*" element={<Home state={state} onPay={handlePay} />} />
      </Routes>
    </HashRouter>
  );
}
