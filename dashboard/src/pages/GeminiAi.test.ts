import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('GeminiAi page never references GEMINI_API_KEY as a display field', () => {
  const src = readFileSync(new URL('./GeminiAi.tsx', import.meta.url), 'utf8');
  assert.match(src, /geminiAiApi\.getStatus/);
  assert.match(src, /apiKeyConfigured/);
  assert.doesNotMatch(src, /GEMINI_API_KEY/);
  assert.doesNotMatch(src, /showSecret|type=["']password["'].*gemini/i);
});

test('geminiAiApi client exposes admin surfaces without a key getter', () => {
  const src = readFileSync(new URL('../services/api.ts', import.meta.url), 'utf8');
  assert.match(src, /export const geminiAiApi/);
  assert.match(src, /getStatus:/);
  assert.match(src, /updateConfig:/);
  assert.match(src, /listKnowledge:/);
  assert.match(src, /setHandover:/);
  assert.match(src, /test:/);
  assert.match(src, /GeminiAiUsageResponse/);
  assert.doesNotMatch(src, /getApiKey|revealKey|GEMINI_API_KEY/);
});

test('GeminiAi page refreshes usage and conversations after dashboard test', () => {
  const src = readFileSync(new URL('./GeminiAi.tsx', import.meta.url), 'utf8');
  assert.match(src, /gemini-dashboard-test/);
  assert.match(src, /usageQuery\.data\?\.summary/);
  assert.match(src, /usageQuery\.data!\.recent/);
  assert.match(src, /invalidateQueries\(\{ queryKey: \['gemini-ai', 'usage'/);
  assert.match(src, /invalidateQueries\(\{ queryKey: \['gemini-ai', 'conversations'/);
});
