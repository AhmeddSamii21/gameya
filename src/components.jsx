import { NavLink, useNavigate } from "react-router-dom";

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

export function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

// --- Shared header for the 3 tab screens ---

export function Header({ state }) {
  const navigate = useNavigate();
  return (
    <header className="top-head">
      <div className="top-row">
        <div>
          <h1 className="app-title">دفتر جمعية العيلة</h1>
          <p className="app-sub">
            قسط {state.monthlyAmount.toLocaleString("en-US")} ج · {state.members.length} أعضاء · شهري
          </p>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="مشاركة"
          onClick={() => navigate("/view")}
        >
          <ShareIcon />
        </button>
      </div>
      <nav className="tabs" aria-label="التنقل الرئيسي">
        <NavLink to="/" end className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          الشهر ده
        </NavLink>
        <NavLink to="/members" className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          الأعضاء
        </NavLink>
        <NavLink to="/schedule" className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
          الجدول
        </NavLink>
      </nav>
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

export function MemberRow({ member, amountLabel, onPay }) {
  const note = member.statusNote || "لسه ما دفعش";
  const tone = member.statusTone || "muted";
  return (
    <div className="member-row">
      <div className="member-info">
        <span className="member-name">{member.name}</span>
        <span className={`member-note tone-${tone}`}>{note}</span>
      </div>
      <span className="member-amount">{amountLabel}</span>
      <button type="button" className="pay-btn" onClick={() => onPay(member.id)}>
        سجّل
      </button>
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
