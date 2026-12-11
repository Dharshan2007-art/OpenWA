// Email-only login page under the bare `node --test` runner.
import '../test-helpers/register-hooks.ts';
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';

let sentUrl: string | null = null;
let sentBody: string | null = null;
let sentCredentials: RequestCredentials | undefined;
let reply: () => Response = okReply;

function okReply(): Response {
  return new Response(
    JSON.stringify({ valid: true, role: 'admin', engineType: 'baileys', scoped: false, apiKeyId: 'key-admin-1' }),
    {
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

function installFetchStub(): void {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    sentUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    sentBody = typeof init?.body === 'string' ? init.body : null;
    sentCredentials = init?.credentials;
    return Promise.resolve(reply());
  }) as typeof fetch;
}

let rtl: typeof import('@testing-library/react');
let Login: (typeof import('./Login.tsx'))['Login'];

before(async () => {
  const { installJsdomGlobals } = await import('../test-helpers/jsdom.ts');
  await installJsdomGlobals();
  (globalThis as Record<string, unknown>).__APP_VERSION__ = '0.0.0-test';
  (globalThis as Record<string, unknown>).__BUILD_TIME__ = '2026-01-01T00:00:00.000Z';
  installFetchStub();
  const { i18nReady } = await import('../i18n/index.ts');
  await i18nReady;
  rtl = await import('@testing-library/react');
  ({ Login } = await import('./Login.tsx'));
});

afterEach(() => {
  sentUrl = null;
  sentBody = null;
  sentCredentials = undefined;
  reply = okReply;
  sessionStorage.clear();
  localStorage.clear();
  rtl.cleanup();
});

function renderLogin(onLogin: (session: unknown) => void = () => undefined) {
  return rtl.render(
    createElement(MemoryRouter, {
      children: createElement(Login, { onLogin: onLogin as never }),
    }),
  );
}

test('login UI is email-only: no API key toggle or API key field', () => {
  const { screen } = rtl;
  renderLogin();
  assert.ok(screen.getByLabelText('Email'));
  assert.ok(screen.getByLabelText('Password'));
  assert.ok(screen.getByRole('button', { name: 'Login' }));
  assert.ok(screen.getByRole('link', { name: 'Forgot password?' }));
  assert.equal(screen.queryByRole('button', { name: 'API key' }), null);
  assert.equal(screen.queryByRole('button', { name: 'Email login' }), null);
  assert.equal(screen.queryByLabelText(/API Key/i), null);
});

test('email/password sign-in lowercases and trims email before posting', async () => {
  const { screen, fireEvent, waitFor } = rtl;
  const logins: unknown[] = [];
  renderLogin(session => logins.push(session));

  // Keep a type=email-valid value; assert client normalization matches backend.
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'Admin@AJ-Academy.Example' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Login' }));

  await waitFor(() => assert.equal(logins.length, 1));
  assert.equal(sentUrl, '/api/auth/session/email');
  assert.ok(sentBody && sentBody.includes('"email":"admin@aj-academy.example"'));
});

test('email/password sign-in posts to /auth/session/email with credentials include', async () => {
  const { screen, fireEvent, waitFor } = rtl;
  const logins: unknown[] = [];
  renderLogin(session => logins.push(session));

  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ops@aj-academy.example' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Login' }));

  await waitFor(() => assert.equal(logins.length, 1));
  assert.equal(sentUrl, '/api/auth/session/email');
  assert.equal(sentCredentials, 'include');
  assert.ok(sentBody && sentBody.includes('ops@aj-academy.example'));
  assert.deepEqual(logins, [{ role: 'admin', engineType: 'baileys', scoped: false, apiKeyId: 'key-admin-1' }]);
});

test('a refused email sign-in is announced', async () => {
  reply = () => new Response(JSON.stringify({ message: 'Invalid email or password' }), { status: 401 });
  const { screen, fireEvent, waitFor } = rtl;
  renderLogin(() => assert.fail('refused login succeeded'));
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ops@aj-academy.example' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: 'Login' }));
  const alert = await waitFor(() => screen.getByRole('alert'));
  assert.match(alert.textContent ?? '', /Invalid email or password/i);
});
