import {
  buildWhatsAppCloudStatusView,
  maskId,
  resolveWhatsAppCloudConfig,
  whatsappCloudConfigErrors,
} from './whatsapp-cloud.config';

describe('whatsapp-cloud.config', () => {
  it('is disabled by default', () => {
    const config = resolveWhatsAppCloudConfig({});
    expect(config.enabled).toBe(false);
    expect(whatsappCloudConfigErrors(config)).toEqual([]);
  });

  it('reports missing secrets when enabled', () => {
    const config = resolveWhatsAppCloudConfig({ WHATSAPP_CLOUD_API_ENABLED: 'true' });
    const errors = whatsappCloudConfigErrors(config);
    expect(errors[0]).toContain('WHATSAPP_CLOUD_API_ACCESS_TOKEN');
    expect(errors[0]).toContain('WHATSAPP_CLOUD_API_APP_SECRET');
  });

  it('normalizes Graph API version', () => {
    expect(resolveWhatsAppCloudConfig({ WHATSAPP_CLOUD_API_VERSION: '21.0' }).version).toBe('v21.0');
    expect(resolveWhatsAppCloudConfig({ WHATSAPP_CLOUD_API_VERSION: 'v22.0' }).version).toBe('v22.0');
  });

  it('redacts secrets from the status view', () => {
    const config = resolveWhatsAppCloudConfig({
      WHATSAPP_CLOUD_API_ENABLED: 'true',
      WHATSAPP_CLOUD_API_ACCESS_TOKEN: 'EAABsupersecret',
      WHATSAPP_CLOUD_API_PHONE_NUMBER_ID: '10987654321',
      WHATSAPP_CLOUD_API_BUSINESS_ACCOUNT_ID: '9988776655',
      WHATSAPP_CLOUD_API_APP_SECRET: 'app-secret-value',
      WHATSAPP_CLOUD_API_VERIFY_TOKEN: 'verify-me',
    });
    const view = buildWhatsAppCloudStatusView(config, 'https://api.example.com');
    const json = JSON.stringify(view);
    expect(json).not.toContain('EAABsupersecret');
    expect(json).not.toContain('app-secret-value');
    expect(json).not.toContain('verify-me');
    expect(view.accessTokenConfigured).toBe(true);
    expect(view.appSecretConfigured).toBe(true);
    expect(view.verifyTokenConfigured).toBe(true);
    expect(view.phoneNumberIdMasked).toBe('*******4321');
    expect(view.callbackUrlHint).toBe('https://api.example.com/api/whatsapp-cloud/webhook');
    expect(view.configured).toBe(true);
  });

  it('masks short ids safely', () => {
    expect(maskId('12')).toBe('****');
    expect(maskId(undefined)).toBeNull();
  });
});
