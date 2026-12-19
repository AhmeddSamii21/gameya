// Due-date notes are computed from the real date, never stored.
import { ARABIC_MONTHS } from "./data/store";
import { STRINGS, fill, countWords, monthLabelForLang } from "./i18n";

export function dueInfo(state, lang = "ar", today = new Date()) {
  // Backwards-compatible: dueInfo(state, todayDate) as before.
  if (lang instanceof Date) {
    today = lang;
    lang = "ar";
  }
  const t = STRINGS[lang] || STRINGS.ar;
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
    label = fill(t.dueLabelFixed, { day });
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
    label = fill(t.dueLabelDate, {
      day,
      month: monthLabelForLang(ARABIC_MONTHS[month - 1], lang),
      year,
    });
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
    text = fill(t.dueRemaining, {
      count: countWords(lang, t, diffDays, "day"),
    });
  } else if (diffDays === 0) {
    text = t.dueToday;
  } else {
    text = fill(t.dueOverdue, {
      count: countWords(lang, t, -diffDays, "day"),
    });
  }

  const tone = diffDays < 0 ? "danger" : diffDays <= 3 ? "warn" : "muted";

  return { diffDays, text, tone, label };
}
