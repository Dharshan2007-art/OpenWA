import { isRecipientHeaderLine, splitDelimitedFields } from './csvFields.ts';
import { normalizePhoneDigits, normalizePhoneText } from './phone.ts';

export const BULK_REPORT_MAX_RECIPIENTS = 500;

// Same rules as parseBulkRecipients in bulkRecipients.ts; keep the two in sync.
const MIN_PHONE_DIGITS = 6;
const MAX_PHONE_DIGITS = 15;
const CHAT_ID = /^[0-9][0-9:-]*@(c\.us|g\.us|s\.whatsapp\.net|lid|newsletter|broadcast)$/i;
const HAS_LETTER = /\p{L}/u;
const NAME_MAX_LENGTH = 100;
const RAW_MAX_LENGTH = 120;

export type RecipientVerdict = 'valid' | 'invalid' | 'duplicate' | 'over_limit';

export interface RecipientEntry {
  /** 1-based line in the pasted text, blank lines counted. */
  line: number;
  raw: string;
  verdict: RecipientVerdict;
  chatId?: string;
  name?: string;
  reason?: string;
  duplicateOfLine?: number;
  /** Short numeric columns (an index, say) that sat beside a valid number and were not used. */
  ignored?: string[];
}

export interface RecipientCounts {
  total: number;
  valid: number;
  invalid: number;
  duplicate: number;
  overLimit: number;
}

export interface RecipientReport {
  entries: RecipientEntry[];
  counts: RecipientCounts;
}

export interface AnalyzeOptions {
  max?: number;
  /** Prefixed to a 10-digit number, for lists saved without a country code. Off unless set. */
  defaultCountryCode?: string;
}

interface Candidate {
  chatId: string;
  name?: string;
}

function parseLine(line: string, countryCode: string): { recipients: Candidate[]; problems: string[]; ignored: string[] } {
  const recipients: Candidate[] = [];
  const problems: string[] = [];
  const shorts: string[] = [];
  let pendingName: string | undefined;

  const addName = (text: string): void => {
    const last = recipients[recipients.length - 1];
    if (last) last.name = last.name ? `${last.name} ${text}` : text;
    else pendingName = pendingName ? `${pendingName} ${text}` : text;
  };
  const addRecipient = (chatId: string): void => {
    recipients.push(pendingName ? { chatId, name: pendingName } : { chatId });
    pendingName = undefined;
  };

  const expandPhoneOnlyField = (field: string): string[] => {
    if (HAS_LETTER.test(field) || !/[,;\t\u060C\u061B]/.test(field)) return [field];
    return field
      .split(/[,;\t\u060C\u061B]/)
      .map(part => part.trim())
      .filter(Boolean);
  };

  for (const rawField of splitDelimitedFields(line)) {
    for (const field of expandPhoneOnlyField(rawField.trim())) {
      if (!field) continue;
      if (field.includes('@')) {
        if (CHAT_ID.test(field)) addRecipient(field);
        else problems.push(`Not a valid WhatsApp ID (an email address?): ${field}`);
        continue;
      }
      if (HAS_LETTER.test(field)) {
        addName(field);
        continue;
      }
      let digits = normalizePhoneDigits(field);
      if (digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS) {
        if (countryCode && digits.length === 10) digits = countryCode + digits;
        addRecipient(`${digits}@c.us`);
      } else if (digits.length > MAX_PHONE_DIGITS) {
        problems.push(`Too long: ${digits.length} digits (a phone number has at most ${MAX_PHONE_DIGITS})`);
      } else if (digits.length > 0) {
        shorts.push(field);
      }
    }
  }

  const ignored: string[] = [];
  if (recipients.length > 0) ignored.push(...shorts);
  else if (problems.length === 0) {
    problems.push(
      shorts.length > 0
        ? `Too short: ${normalizePhoneDigits(shorts[0]).length} digits (at least ${MIN_PHONE_DIGITS} needed)`
        : 'No phone number found',
    );
  }
  return { recipients, problems, ignored };
}

/** Give every non-blank line a verdict. Nothing is dropped without an entry saying why. */
export function analyzeBulkRecipients(text: string, options: AnalyzeOptions = {}): RecipientReport {
  const max = options.max ?? BULK_REPORT_MAX_RECIPIENTS;
  const countryCode = (options.defaultCountryCode ?? '').replace(/\D/g, '');
  const firstLineOf = new Map<string, number>();
  const entries: RecipientEntry[] = [];
  let valid = 0;

  normalizePhoneText(text)
    .split(/\r\n?|\n/)
    .forEach((rawLine, index) => {
      if (!rawLine.trim()) return;
      const line = index + 1;
      // Skip CSV headers such as `phone,name` so they are not reported as invalid rows.
      if (isRecipientHeaderLine(rawLine)) return;
      const raw = rawLine.trim().slice(0, RAW_MAX_LENGTH);
      const parsed = parseLine(rawLine, countryCode);

      for (const candidate of parsed.recipients) {
        const base: RecipientEntry = {
          line,
          raw,
          verdict: 'valid',
          chatId: candidate.chatId,
          ...(candidate.name ? { name: candidate.name.slice(0, NAME_MAX_LENGTH) } : {}),
          ...(parsed.ignored.length ? { ignored: parsed.ignored } : {}),
        };
        const first = firstLineOf.get(candidate.chatId);
        if (first !== undefined) {
          entries.push({ ...base, verdict: 'duplicate', duplicateOfLine: first, reason: `Already listed on line ${first}` });
          continue;
        }
        firstLineOf.set(candidate.chatId, line);
        if (valid >= max) {
          entries.push({ ...base, verdict: 'over_limit', reason: `Over the limit of ${max} recipients` });
        } else {
          valid++;
          entries.push(base);
        }
      }
      for (const reason of parsed.problems) entries.push({ line, raw, verdict: 'invalid', reason });
    });

  const count = (verdict: RecipientVerdict): number => entries.filter(e => e.verdict === verdict).length;
  return {
    entries,
    counts: {
      total: entries.length,
      valid: count('valid'),
      invalid: count('invalid'),
      duplicate: count('duplicate'),
      overLimit: count('over_limit'),
    },
  };
}

/** The preview of one message. The server's rendering stays authoritative. */
export function renderRecipientText(
  template: string,
  name: string | undefined,
  fallbackName = '',
  phone = '',
): string {
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, name || fallbackName)
    .replace(/\{\{\s*phone\s*\}\}/gi, phone);
}