import { validateEnv } from '../../config/env.validation';

describe('WhatsApp Cloud API env validation', () => {
  it('allows Cloud API disabled without secrets', () => {
    expect(() => validateEnv({ WHATSAPP_CLOUD_API_ENABLED: 'false' })).not.toThrow();
    expect(() => validateEnv({})).not.toThrow();
  });

  it('requires secrets when enabled', () => {
    expect(() => validateEnv({ WHATSAPP_CLOUD_API_ENABLED: 'true' })).toThrow(
      /WHATSAPP_CLOUD_API_ACCESS_TOKEN/,
    );
  });

  it('accepts a complete enabled configuration', () => {
    expect(() =>
      validateEnv({
        WHATSAPP_CLOUD_API_ENABLED: 'true',
        WHATSAPP_CLOUD_API_ACCESS_TOKEN: 'token',
        WHATSAPP_CLOUD_API_PHONE_NUMBER_ID: '123',
        WHATSAPP_CLOUD_API_APP_SECRET: 'secret',
        WHATSAPP_CLOUD_API_VERIFY_TOKEN: 'verify',
        WHATSAPP_CLOUD_API_VERSION: 'v22.0',
      }),
    ).not.toThrow();
  });

  it('rejects a malformed Graph API version', () => {
    expect(() => validateEnv({ WHATSAPP_CLOUD_API_VERSION: 'twenty-two' })).toThrow(
      /WHATSAPP_CLOUD_API_VERSION/,
    );
  });
});
