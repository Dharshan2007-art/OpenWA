/**
 * Per-recipient placeholder resolution for bulk sends. Everything here is a preview/pre-flight aid:
 * the server renders and re-checks every message, and refuses one with an unresolved {{key}}.
 */
export const PLACEHOLDER_KEY_PATTERN = /\{\{\s*([\w.-]+)\s*\}\}/g;

const SEPARATORS = /[,;\t\u060C\u061B]/;
const PHONE_COLUMNS = new Set(['phone', 'number', 'mobile', 'whatsapp', 'phone_number', 'mobile_number', 'contact', 'chatid', 'chat_id']);
const AUTO_KEYS = ['name', 'first_name', 'last_name', 'phone'];

const unquote = (field: string): string => field.replace(/^"/, '').replace(/"$/, '').trim();
const normalizeColumn = (name: string): string =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');

/** The distinct {{keys}} in a text, in the form they are written. */
export function placeholderKeys(text: string): string[] {
  const keys = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_KEY_PATTERN)) keys.add(match[1]);
  return [...keys];
}

export interface RecipientTable {
  /** True when the first non-blank line was a header row naming the columns. */
  hasHeader: boolean;
  /** Header columns other than the phone column. */
  columns: string[];
  /** Fields per 1-based line number of the pasted text. */
  rows: Map<number, Record<string, string>>;
}

/**
 * Reads a CSV header row (for example `phone,name,company`) so extra columns become usable placeholders.
 * A first line that holds a phone number or chat id is data, not a header, and nothing is mapped.
 */
export function parseRecipientTable(text: string): RecipientTable {
  const empty: RecipientTable = { hasHeader: false, columns: [], rows: new Map() };
  const lines = text.split(/\r\n?|\n/);
  const first = lines.findIndex(line => line.trim() !== '');
  if (first < 0) return empty;

  const rawHeader = lines[first].split(SEPARATORS);
  if (rawHeader.some(field => field.replace(/\D/g, '').length >= 6 || field.includes('@'))) return empty;
  const header = rawHeader.map(field => normalizeColumn(unquote(field.trim())));
  if (!header.some(column => PHONE_COLUMNS.has(column))) return empty;

  const rows = new Map<number, Record<string, string>>();
  for (let i = first + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const fields = lines[i].split(SEPARATORS).map(field => unquote(field.trim()));
    const record: Record<string, string> = {};
    header.forEach((column, index) => {
      if (column && fields[index]) record[column] = fields[index];
    });
    rows.set(i + 1, record);
  }
  return { hasHeader: true, columns: header.filter(column => column && !PHONE_COLUMNS.has(column)), rows };
}

/** A key the tester fills per recipient, so it needs no shared value typed in. */
export function isAutoKey(key: string, csvColumns: string[]): boolean {
  const lower = key.toLowerCase();
  return AUTO_KEYS.includes(lower) || csvColumns.includes(lower);
}

/**
 * The variables for one recipient, keyed exactly as the placeholders are written in the text.
 * Priority: CSV column, then derived name/phone, then the shared template values. A missing name takes the
 * fallback (when one is set). A key with no value is left out, so it shows as unresolved.
 */
export function buildRecipientVars(
  recipient: { chatId: string; name?: string },
  fields: Record<string, string>,
  hasHeader: boolean,
  keys: string[],
  fallbackName: string,
  shared: Record<string, string>,
): Record<string, string> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(shared)) if (value?.trim()) base[key.toLowerCase()] = value.trim();
  for (const [key, value] of Object.entries(fields)) if (value) base[key.toLowerCase()] = value;

  let fullName = fields.name?.trim() || '';
  if (!fullName && hasHeader) fullName = [fields.first_name, fields.last_name].filter(Boolean).join(' ').trim();
  if (!fullName && !hasHeader) fullName = recipient.name?.trim() || '';
  const parts = fullName.split(/\s+/).filter(Boolean);
  const phone = fields.phone?.trim() || (recipient.chatId.endsWith('@c.us') ? recipient.chatId.split('@')[0] : '');

  if (fullName) base.name = fullName;
  const first = fields.first_name?.trim() || parts[0] || '';
  if (first) base.first_name = first;
  const last = fields.last_name?.trim() || parts.slice(1).join(' ');
  if (last) base.last_name = last;
  if (phone) base.phone = phone;
  if (fallbackName) {
    if (!base.name) base.name = fallbackName;
    if (!base.first_name) base.first_name = fallbackName;
  }

  const vars: Record<string, string> = {};
  for (const key of keys) {
    const value = base[key.toLowerCase()];
    if (value) vars[key] = value;
  }
  return vars;
}

/** The placeholders in `text` that `vars` has no value for. */
export function findUnresolved(text: string, vars: Record<string, string>): string[] {
  return placeholderKeys(text).filter(key => !vars[key]);
}

/** The text as the server will render it; an unresolved placeholder stays visible. */
export function renderPreview(text: string, vars: Record<string, string>): string {
  return text.replace(PLACEHOLDER_KEY_PATTERN, (match, key: string) => vars[key] ?? match);
}