/** Match backend `normalizeDashboardLoginEmail` for login/reset form submissions. */
export function normalizeDashboardLoginEmail(raw: string): string {
  const trimmed = raw.trim();
  let unquoted = trimmed;
  if (trimmed.length >= 2) {
    const start = trimmed[0];
    const end = trimmed[trimmed.length - 1];
    if ((start === '"' && end === '"') || (start === "'" && end === "'")) {
      unquoted = trimmed.slice(1, -1).trim();
    }
  }
  return unquoted
    .normalize('NFKC')
    .replace(/\s*@\s*/g, '@')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .toLowerCase();
}
