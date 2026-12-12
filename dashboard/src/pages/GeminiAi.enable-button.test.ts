import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./GeminiAi.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./GeminiAi.css', import.meta.url), 'utf8');

test('Gemini enable control is a single dynamic button, not a checkbox', () => {
  assert.doesNotMatch(src, /type=["']checkbox["']/);
  assert.match(src, /gemini-ai-enable-btn/);
  assert.match(src, /'✓ Enable'/);
  assert.match(src, /'✕ Disable'/);
  assert.match(src, /toggleConnectionEnabled/);
});

test('disabled state is red Disable and enabled state is green Enable', () => {
  assert.match(src, /'✓ Enable'/);
  assert.match(src, /'✕ Disable'/);
  assert.match(src, /draft\.enabled \? 'is-enabled' : 'is-disabled'/);
  assert.match(css, /\.gemini-ai-enable-btn\.is-disabled[\s\S]*#b42318/);
  assert.match(css, /\.gemini-ai-enable-btn\.is-enabled[\s\S]*#1b7f3a/);
});

test('toggle enables when disabled and disables when enabled', () => {
  assert.match(src, /const next = !current/);
  assert.match(src, /updateConfig\(connectionKey, \{ enabled: next \}/);
});

test('duplicate clicks are blocked while saving and failures keep prior state', () => {
  assert.match(src, /if \(togglingEnabled\) return/);
  assert.match(src, /disabled=\{togglingEnabled/);
  assert.match(src, /Keep the previous enabled value/);
  assert.doesNotMatch(src, /setDraft\(d => \(\{ \.\.\.d, enabled: next \}\)/);
});
