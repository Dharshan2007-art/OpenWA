import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBulkRecipients, renderRecipientText } from './bulkRecipientsReport.ts';

const entries = (text: string, options?: Parameters<typeof analyzeBulkRecipients>[1]) =>
  analyzeBulkRecipients(text, options).entries;

test('a plain number is valid', () => {
  const [e] = entries('919876543210');
  assert.equal(e.verdict, 'valid');
  assert.equal(e.chatId, '919876543210@c.us');
});

test('number, name and name, number both carry the name', () => {
  assert.equal(entries('919876543210, Ravi')[0].name, 'Ravi');
  assert.equal(entries('Ravi, 919876543210')[0].name, 'Ravi');
});

test('a Tamil name is kept as written', () => {
  assert.equal(entries('919876543210, முருகன்')[0].name, 'முருகன்');
});

test('a repeated number is a duplicate that names its first line', () => {
  const report = analyzeBulkRecipients('919876543210, Ravi\n919876543211\n+91 98765 43210, Other');
  const dup = report.entries[2];
  assert.equal(dup.verdict, 'duplicate');
  assert.equal(dup.duplicateOfLine, 1);
  assert.deepEqual(report.counts, { total: 3, valid: 2, invalid: 0, duplicate: 1, overLimit: 0 });
});

test('an email is invalid with a reason', () => {
  const [e] = entries('ravi@example.com');
  assert.equal(e.verdict, 'invalid');
  assert.match(e.reason ?? '', /email/);
});

test('too short and too long numbers are invalid', () => {
  assert.match(entries('12345')[0].reason ?? '', /Too short/);
  assert.match(entries('1234567890123456')[0].reason ?? '', /Too long/);
});

test('text with no number is invalid', () => {
  assert.match(entries('hello')[0].reason ?? '', /No phone number/);
});

test('an index column beside a number is noted, not used', () => {
  const [e] = entries('1,919876543210');
  assert.equal(e.verdict, 'valid');
  assert.deepEqual(e.ignored, ['1']);
});

test('a group id passes through', () => {
  const [e] = entries('120363012345678901-1234567890@g.us');
  assert.equal(e.verdict, 'valid');
  assert.equal(e.chatId, '120363012345678901-1234567890@g.us');
});

test('501 numbers: 500 valid and the last is over the limit, not dropped', () => {
  const text = Array.from({ length: 501 }, (_, i) => `91${9000000000 + i}`).join('\n');
  const report = analyzeBulkRecipients(text);
  assert.equal(report.counts.valid, 500);
  assert.equal(report.counts.overLimit, 1);
  assert.equal(report.entries[500].verdict, 'over_limit');
});

test('blank lines still count in line numbers', () => {
  assert.equal(entries('\n\n919876543210')[0].line, 3);
});

test('CR and CRLF line endings both split lines', () => {
  assert.equal(entries('919876543210\r919876543211').length, 2);
  assert.equal(entries('919876543210\r\n919876543211').length, 2);
});

test('default country code applies to 10-digit numbers only when set', () => {
  assert.equal(entries('9876543210', { defaultCountryCode: '91' })[0].chatId, '919876543210@c.us');
  assert.equal(entries('9876543210')[0].chatId, '9876543210@c.us');
  assert.equal(entries('919876543210', { defaultCountryCode: '91' })[0].chatId, '919876543210@c.us');
});

test('a bad item beside a good one gets its own entry', () => {
  const report = analyzeBulkRecipients('919876543210, bad@x.com');
  assert.equal(report.counts.valid, 1);
  assert.equal(report.counts.invalid, 1);
});

test('every non-blank line is accounted for', () => {
  const text = ['919876543210', 'nope', '', '12', 'a@b.c', '919876543210', '+91 98765 43211, Sam'].join('\n');
  const lines = new Set(entries(text).map(e => e.line));
  for (const n of [1, 2, 4, 5, 6, 7]) assert.ok(lines.has(n), `line ${n} has no entry`);
});

test('the name placeholder is rendered, with a fallback', () => {
  assert.equal(renderRecipientText('Hi {{name}}!', 'Ravi'), 'Hi Ravi!');
  assert.equal(renderRecipientText('Hi {{ Name }}!', undefined, 'there'), 'Hi there!');
});

test('phone placeholder is rendered', () => {
  assert.equal(renderRecipientText('Call {{phone}}', 'Ravi', 'there', '919876543210'), 'Call 919876543210');
});

test('CSV header phone,name is skipped and data rows keep names', () => {
  const report = analyzeBulkRecipients(
    ['phone,name', '+9162812345678,Arun', '+919876543210,Globex', '+919876543211,Karthik'].join('\n'),
  );
  assert.equal(report.counts.valid, 3);
  assert.equal(report.counts.invalid, 0);
  assert.deepEqual(
    report.entries.map(e => e.name),
    ['Arun', 'Globex', 'Karthik'],
  );
});

test('TXT phone,name lines and phone-only lines both work', () => {
  const report = analyzeBulkRecipients('+9162812345678,Arun\n+919876543210\n+919876543211,Karthik');
  assert.equal(report.counts.valid, 3);
  assert.equal(report.entries[0].name, 'Arun');
  assert.equal(report.entries[1].name, undefined);
  assert.equal(report.entries[2].name, 'Karthik');
});

test('quoted CSV names with commas are preserved', () => {
  const [e] = entries('+919876543210,"Globex, Inc"');
  assert.equal(e.verdict, 'valid');
  assert.equal(e.name, 'Globex, Inc');
});

test('missing names stay valid', () => {
  const [e] = entries('+919876543210,');
  assert.equal(e.verdict, 'valid');
  assert.equal(e.name, undefined);
});
