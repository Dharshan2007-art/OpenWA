import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRecipientVars,
  parseRecipientTable,
  placeholderKeys,
  renderPreview,
} from './templateResolve.ts';

test('parseRecipientTable maps phone,name CSV including quoted commas', () => {
  const table = parseRecipientTable(
    ['phone,name', '+919876543210,"Globex, Inc"', '+9162812345678,Arun'].join('\n'),
  );
  assert.equal(table.hasHeader, true);
  assert.deepEqual(table.columns, ['name']);
  assert.equal(table.rows.get(2)?.name, 'Globex, Inc');
  assert.equal(table.rows.get(3)?.name, 'Arun');
});

test('buildRecipientVars personalizes name and phone independently', () => {
  const keys = placeholderKeys('Hello {{name}}, your number is {{phone}}');
  const arun = buildRecipientVars(
    { chatId: '9162812345678@c.us', name: 'Arun' },
    {},
    false,
    keys,
    'there',
    {},
  );
  const globex = buildRecipientVars(
    { chatId: '919876543210@c.us', name: 'Globex' },
    {},
    false,
    keys,
    'there',
    {},
  );
  assert.equal(renderPreview('Hello {{name}}', arun), 'Hello Arun');
  assert.equal(renderPreview('Hello {{name}}', globex), 'Hello Globex');
  assert.equal(arun.phone, '9162812345678');
  assert.notEqual(arun.name, globex.name);
});

test('missing name falls back to there while phone still works', () => {
  const keys = placeholderKeys('Hi {{name}} / {{phone}}');
  const vars = buildRecipientVars(
    { chatId: '919876543210@c.us' },
    {},
    false,
    keys,
    'there',
    {},
  );
  assert.equal(vars.name, 'there');
  assert.equal(vars.phone, '919876543210');
  assert.equal(renderPreview('Hi {{name}} / {{phone}}', vars), 'Hi there / 919876543210');
});
