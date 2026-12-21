import { STRINGS, fill, monthLabelForLang } from "./i18n";
import { memberDueAmount } from "./data/store";

export function buildReminderText(state, member, info, link, lang = "ar") {
  const t = STRINGS[lang] || STRINGS.ar;
  const amount = memberDueAmount(state, member).toLocaleString("en-US");
  const receiverName = state.members[state.currentMonth - 1]?.name ?? "";
  const receiverPart = receiverName
    ? fill(t.reminderReceiverPart, { receiver: receiverName })
    : "";
  const lines = [
    fill(t.reminderLine1, {
      name: member.name,
      amount,
      month: state.currentMonth,
      label: monthLabelForLang(state.currentMonthLabel, lang),
      receiverPart,
    }),
  ];
  if (info) lines.push(info.label);
  lines.push(fill(t.reminderLedgerLink, { link }));
  lines.push(t.reminderThanks);
  return lines.join("\n");
}
