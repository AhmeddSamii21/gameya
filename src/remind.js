export function buildReminderText(state, member, info, link) {
  const amount = state.monthlyAmount.toLocaleString("en-US");
  const receiverName = state.members[state.currentMonth - 1]?.name ?? "";
  const receiverPart = receiverName ? `، والمستلم ${receiverName}` : "";
  const lines = [
    `مساء الخير يا ${member.name}، تذكير بسيط بقسط الجمعية الشهر ده: ${amount} جنيه، شهر ${state.currentMonth} · ${state.currentMonthLabel}${receiverPart}.`,
  ];
  if (info) lines.push(info.label);
  lines.push(`دي ورقتك في الدفتر: ${link}`);
  lines.push("شكراً ليك");
  return lines.join("\n");
}
