/**
 * Maps Forgot Password HTTP outcomes to safe, user-facing copy.
 * Never surfaces stack traces or internal diagnostics.
 */
export function resolvePasswordResetRequestError(input: {
  status: number;
  message?: unknown;
  networkFailure?: boolean;
  connectionErrorFallback: string;
}): string {
  if (input.networkFailure) {
    return input.connectionErrorFallback;
  }

  if (input.status === 429) {
    return 'Too many attempts. Please wait before trying again.';
  }

  if (input.status === 503) {
    return typeof input.message === 'string' && input.message.trim()
      ? input.message.trim()
      : 'Password reset is temporarily unavailable. Contact your administrator.';
  }

  if (typeof input.message === 'string') {
    const trimmed = input.message.trim();
    // Nest Throttler / generic wrappers; keep copy short and non-technical.
    if (trimmed && !/ThrottlerException|Internal Server Error|Exception/i.test(trimmed)) {
      // Cap length so oversized gateway bodies cannot flood the form.
      return trimmed.length > 240 ? `${trimmed.slice(0, 237)}...` : trimmed;
    }
  }

  if (input.status >= 500) {
    return 'Password reset is temporarily unavailable. Contact your administrator.';
  }

  return input.connectionErrorFallback;
}
