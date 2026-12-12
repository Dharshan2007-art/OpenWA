import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./MessageTester.tsx', import.meta.url), 'utf8');

test('reuses the existing Upload CSV/TXT control without a second upload button', () => {
  const uploads = src.match(/bulkRecipientsUpload/g) ?? [];
  assert.equal(uploads.length, 1);
  assert.match(src, /accept=["']\.txt,\.csv["']/);
});

test('shows recipient preview table with phone, name and status', () => {
  assert.match(src, /Phone number/);
  assert.match(src, /Recipient name/);
  assert.match(src, />Status</);
  assert.match(src, /bulk-recipient-preview-table/);
  assert.match(src, /Total \{bulkReport\.counts\.total\}/);
});

test('variable mapping quick reference inserts name and phone placeholders', () => {
  assert.match(src, /Variable Mapping – Quick Reference/);
  assert.match(src, /\{\{name\}\}/);
  assert.match(src, /\{\{phone\}\}/);
  assert.match(src, /setContent\(current => `\$\{current\}\{\{name\}\}`\)/);
  assert.match(src, /setContent\(current => `\$\{current\}\{\{phone\}\}`\)/);
});

test('bulk send still attaches per-recipient variables for personalization', () => {
  assert.match(src, /bulkNameVars\(message\.chatId\)/);
  assert.match(src, /buildBulkMessages/);
  assert.match(src, /bulkFallbackName/);
});
