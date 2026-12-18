// Arabic grammar helpers for Gameya (جمعية).
// Handles pluralization and number forms for common cases.

/**
 * Arabic number-to-word helper with plural forms.
 * @param {number} n - The number to format
 * @param {{one: string, two: string, few: string, many: string}} forms - Word forms
 * @returns {string} Formatted Arabic text
 */
export function arabicCount(n, forms) {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}