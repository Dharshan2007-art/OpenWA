import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePasswordResetRequestError } from './forgotPasswordErrors.ts';

const connection = 'Unable to connect to server. Please try again.';

test('HTTP 429 displays the rate-limit message', () => {
  assert.equal(
    resolvePasswordResetRequestError({
      status: 429,
      message: 'ThrottlerException: Too Many Requests',
      connectionErrorFallback: connection,
    }),
    'Too many attempts. Please wait before trying again.',
  );
});

test('HTTP 503 displays the administrator-unavailable message', () => {
  assert.equal(
    resolvePasswordResetRequestError({
      status: 503,
      message: 'Password reset is temporarily unavailable. Contact your administrator.',
      connectionErrorFallback: connection,
    }),
    'Password reset is temporarily unavailable. Contact your administrator.',
  );
  assert.equal(
    resolvePasswordResetRequestError({
      status: 503,
      connectionErrorFallback: connection,
    }),
    'Password reset is temporarily unavailable. Contact your administrator.',
  );
});

test('other HTTP errors prefer a safe backend message when available', () => {
  assert.equal(
    resolvePasswordResetRequestError({
      status: 403,
      message: 'Request origin is not allowed',
      connectionErrorFallback: connection,
    }),
    'Request origin is not allowed',
  );
  assert.equal(
    resolvePasswordResetRequestError({
      status: 500,
      message: 'Internal Server Error',
      connectionErrorFallback: connection,
    }),
    'Password reset is temporarily unavailable. Contact your administrator.',
  );
});

test('network failures display the connection-error message', () => {
  assert.equal(
    resolvePasswordResetRequestError({
      status: 0,
      networkFailure: true,
      connectionErrorFallback: connection,
    }),
    connection,
  );
});
