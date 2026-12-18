// All data access lives here. The UI never touches localStorage directly.
// Later this file can be swapped for a backend without rewriting the UI.

const KEY = "gameya:v1";

function seedState() {
  return {
    monthlyAmount: 2000,
    currentMonth: 4,
    currentMonthLabel: "ديسمبر",
    lastUpdated: new Date().toISOString(),
    members: [
      { id: "m1", name: "محمد علي" },
      { id: "m2", name: "منى حسن" },
      { id: "m3", name: "كريم سمير", statusNote: "متأخر يومين", statusTone: "unpaid" },
      { id: "m4", name: "هبة محمود" },
      { id: "m5", name: "عمر خالد", statusNote: "آخر ميعاد النهارده", statusTone: "amber" },
      { id: "m6", name: "داليا فؤاد" },
      { id: "m7", name: "مصطفى رضا" },
      { id: "m8", name: "نهى أشرف" },
      { id: "m9", name: "يوسف نبيل" },
      { id: "m10", name: "سارة إبراهيم", statusNote: "باقي 3 أيام", statusTone: "muted" },
    ],
    payments: {
      4: { m1: true, m2: true, m4: true, m6: true, m7: true, m8: true, m9: true },
    },
  };
}

function save(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function getState() {
  const raw = localStorage.getItem(KEY);
  if (!raw) {
    const state = seedState();
    save(state);
    return state;
  }
  try {
    return JSON.parse(raw);
  } catch {
    const state = seedState();
    save(state);
    return state;
  }
}

export function markPaid(memberId) {
  const state = getState();
  const month = state.currentMonth;
  if (!state.payments[month]) state.payments[month] = {};
  state.payments[month][memberId] = true;

  // Once paid, the old unpaid note no longer applies.
  const member = state.members.find((m) => m.id === memberId);
  if (member) {
    delete member.statusNote;
    delete member.statusTone;
  }

  state.lastUpdated = new Date().toISOString();
  save(state);
  return state;
}

export function addMember(name) {
  const state = getState();
  const cleanName = name.trim();
  if (!cleanName) return state;

  // Next free id like "m11", "m12", ...
  const used = new Set(state.members.map((m) => m.id));
  let n = state.members.length + 1;
  while (used.has("m" + n)) n += 1;

  state.members.push({ id: "m" + n, name: cleanName });
  state.lastUpdated = new Date().toISOString();
  save(state);
  return state;
}

// Small helpers used by several screens.
export function isPaid(state, memberId, month = state.currentMonth) {
  return Boolean(state.payments?.[month]?.[memberId]);
}

export function formatMoney(amount) {
  return amount.toLocaleString("en-US");
}
