// Due-date notes are computed from the real date, never stored.
import { arabicCount } from "./arabic";
import { ARABIC_MONTHS } from "./data/store";

export function dueInfo(state, today = new Date()) {
  if (!state || !today || Number.isNaN(today.getTime())) return null;

  const todayMidnight = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );

  let dueDateObj = null;
  let label = null;

  if (state.dueMode === "fixed") {
    const day = Number(state.dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    const lastDay = new Date(
      today.getFullYear(),
      today.getMonth() + 1,
      0,
    ).getDate();
    const dueDay = Math.min(day, lastDay);
    dueDateObj = new Date(today.getFullYear(), today.getMonth(), dueDay);
    label = `آخر ميعاد للدفع: يوم ${day} من كل شهر`;
  } else if (state.dueMode === "date") {
    const raw = state.dueDate;
    if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return null;
    }
    const [year, month, day] = raw.split("-").map(Number);
    const parsed = new Date(year, month - 1, day);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null;
    }
    dueDateObj = parsed;
    label = `آخر ميعاد للدفع: ${day} ${ARABIC_MONTHS[month - 1]} ${year}`;
  } else {
    return null;
  }

  const dueMidnight = new Date(
    dueDateObj.getFullYear(),
    dueDateObj.getMonth(),
    dueDateObj.getDate(),
  );
  const diffDays = Math.round(
    (dueMidnight - todayMidnight) / (1000 * 60 * 60 * 24),
  );

  let text;
  if (diffDays > 0) {
    text = `باقي ${arabicCount(diffDays, { one: "يوم", two: "يومين", few: "أيام", many: "يوم" })}`;
  } else if (diffDays === 0) {
    text = "آخر ميعاد النهارده";
  } else {
    text = `متأخر ${arabicCount(-diffDays, { one: "يوم", two: "يومين", few: "أيام", many: "يوم" })}`;
  }

  const tone = diffDays < 0 ? "danger" : diffDays <= 3 ? "warn" : "muted";

  return { diffDays, text, tone, label };
}
