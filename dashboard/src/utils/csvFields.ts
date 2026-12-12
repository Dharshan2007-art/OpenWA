const PHONE_HEADER_COLUMNS = new Set([
  'phone',
  'number',
  'mobile',
  'whatsapp',
  'phone_number',
  'mobile_number',
  'contact',
  'chatid',
  'chat_id',
]);

function normalizeHeaderColumn(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
}

/** True when the line is a CSV header naming a phone column (not a data row). */
export function isRecipientHeaderLine(line: string): boolean {
  const fields = splitDelimitedFields(line).map(f => normalizeHeaderColumn(f));
  if (!fields.some(column => PHONE_HEADER_COLUMNS.has(column))) return false;
  // A real data row with a phone number / chat id is never a header.
  return !fields.some(field => field.replace(/\D/g, '').length >= 6 || field.includes('@'));
}

/**
 * Split one CSV/TSV-style line into fields, respecting double-quoted values
 * (including commas and semicolons inside quotes). Quotes are RFC-style:
 * a doubled "" inside a quoted field becomes a single ".
 */
export function splitDelimitedFields(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  const separators = new Set([',', ';', '\t', '\u060C', '\u061B']);

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (separators.has(ch)) {
      fields.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  fields.push(current.trim());
  return fields;
}
