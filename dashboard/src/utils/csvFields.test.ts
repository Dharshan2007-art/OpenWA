import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecipientHeaderLine, splitDelimitedFields } from './csvFields.ts';

test('splits plain CSV fields', () => {
  assert.deepEqual(splitDelimitedFields('+919876543210,Arun'), ['+919876543210', 'Arun']);
});

test('keeps commas inside quoted names', () => {
  assert.deepEqual(splitDelimitedFields('+919876543210,"Globex, Inc"'), [
    '+919876543210',
    'Globex, Inc',
  ]);
});

test('unescapes doubled quotes inside a quoted field', () => {
  assert.deepEqual(splitDelimitedFields('919876543210,"She said ""hi"""'), [
    '919876543210',
    'She said "hi"',
  ]);
});

test('detects phone,name headers and rejects data rows', () => {
  assert.equal(isRecipientHeaderLine('phone,name'), true);
  assert.equal(isRecipientHeaderLine('Phone Number,Name'), true);
  assert.equal(isRecipientHeaderLine('+919876543210,Arun'), false);
  assert.equal(isRecipientHeaderLine('Arun only'), false);
});
