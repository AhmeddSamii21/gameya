import { STRINGS, fill, monthLabelForLang } from "./i18n";
import { memberDueAmount, formatMoney, isSeasonActive, seasonDeferDaysFor } from "./data/store";
import { currencyConfigFor, longUnitForMode, egpSuffix } from "./currency";

export function buildReminderText(state, member, info, link, lang = "ar") {
  const t = STRINGS[lang] || STRINGS.ar;
  const due = memberDueAmount(state, member);
  const amount = formatMoney(due);
  const cfg = currencyConfigFor(state);
  const receiverName = state.members[state.currentMonth - 1]?.name ?? "";
  const receiverPart = receiverName
    ? fill(t.reminderReceiverPart, { receiver: receiverName })
    : "";
  const lines = [
    fill(t.reminderLine1, {
      name: member.name,
      amount,
      unit: longUnitForMode(cfg.mode, t),
      egpPart: egpSuffix(due, cfg, t),
      month: state.currentMonth,
      label: monthLabelForLang(state.currentMonthLabel, lang),
      receiverPart,
    }),
  ];
  
  // Stage 28: Add deferral note when season is active
  if (isSeasonActive(state)) {
    const deferDays = seasonDeferDaysFor(state);
    if (deferDays > 0) {
      lines.push(fill(t.seasonReminderNote, { days: deferDays }));
    }
  }
  
  if (info) lines.push(info.label);
  lines.push(fill(t.reminderLedgerLink, { link }));
  lines.push(t.reminderThanks);
  return lines.join("\n");
}
