/**
 * WhatsApp Cloud API (Meta) configuration.
 *
 * Secrets stay in process env / Render env vars — never returned by status endpoints.
 * Disabled by default so existing Baileys / whatsapp-web.js deployments are unaffected.
 */

export const DEFAULT_WHATSAPP_CLOUD_API_VERSION = 'v22.0';
export const WHATSAPP_CLOUD_GRAPH_HOST = 'https://graph.facebook.com';

export interface WhatsAppCloudConfig {
  enabled: boolean;
  version: string;
  accessToken: string | undefined;
  phoneNumberId: string | undefined;
  businessAccountId: string | undefined;
  appSecret: string | undefined;
  verifyToken: string | undefined;
  /** Public callback path Meta should call (relative to BASE_URL /api). */
  webhookPath: string;
}

export function resolveWhatsAppCloudConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppCloudConfig {
  const versionRaw = env.WHATSAPP_CLOUD_API_VERSION?.trim();
  // Accept "v22.0" or "22.0"; always normalize to "vN.N".
  let version = DEFAULT_WHATSAPP_CLOUD_API_VERSION;
  if (versionRaw) {
    version = versionRaw.startsWith('v') ? versionRaw : `v${versionRaw}`;
  }

  return {
    enabled: env.WHATSAPP_CLOUD_API_ENABLED === 'true',
    version,
    accessToken: trimOrUndefined(env.WHATSAPP_CLOUD_API_ACCESS_TOKEN),
    phoneNumberId: trimOrUndefined(env.WHATSAPP_CLOUD_API_PHONE_NUMBER_ID),
    businessAccountId: trimOrUndefined(env.WHATSAPP_CLOUD_API_BUSINESS_ACCOUNT_ID),
    appSecret: trimOrUndefined(env.WHATSAPP_CLOUD_API_APP_SECRET),
    verifyToken: trimOrUndefined(env.WHATSAPP_CLOUD_API_VERIFY_TOKEN),
    webhookPath: '/whatsapp-cloud/webhook',
  };
}

function trimOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * When enabled, all secrets required for inbound verification + outbound Graph calls must be set.
 * Business Account ID is recommended but not strictly required for message send (phone number id is).
 */
export function whatsappCloudConfigErrors(config: WhatsAppCloudConfig): string[] {
  if (!config.enabled) return [];
  const missing: string[] = [];
  if (!config.accessToken) missing.push('WHATSAPP_CLOUD_API_ACCESS_TOKEN');
  if (!config.phoneNumberId) missing.push('WHATSAPP_CLOUD_API_PHONE_NUMBER_ID');
  if (!config.appSecret) missing.push('WHATSAPP_CLOUD_API_APP_SECRET');
  if (!config.verifyToken) missing.push('WHATSAPP_CLOUD_API_VERIFY_TOKEN');
  if (missing.length === 0) return [];
  return [
    `WHATSAPP_CLOUD_API_ENABLED=true requires ${missing.join(', ')}. ` +
      'Configure them in the host environment (e.g. Render), not in the dashboard.',
  ];
}

/** Safe status payload — never includes secret values. */
export interface WhatsAppCloudStatusView {
  enabled: boolean;
  configured: boolean;
  missingConfig: string[];
  version: string;
  phoneNumberIdConfigured: boolean;
  phoneNumberIdMasked: string | null;
  businessAccountIdConfigured: boolean;
  businessAccountIdMasked: string | null;
  accessTokenConfigured: boolean;
  appSecretConfigured: boolean;
  verifyTokenConfigured: boolean;
  webhookPath: string;
  callbackUrlHint: string;
  coexistenceNote: string;
}

export function buildWhatsAppCloudStatusView(
  config: WhatsAppCloudConfig,
  baseUrl?: string,
): WhatsAppCloudStatusView {
  const missing = whatsappCloudConfigErrors(config).length
    ? [
        !config.accessToken ? 'WHATSAPP_CLOUD_API_ACCESS_TOKEN' : null,
        !config.phoneNumberId ? 'WHATSAPP_CLOUD_API_PHONE_NUMBER_ID' : null,
        !config.appSecret ? 'WHATSAPP_CLOUD_API_APP_SECRET' : null,
        !config.verifyToken ? 'WHATSAPP_CLOUD_API_VERIFY_TOKEN' : null,
      ].filter((v): v is string => v !== null)
    : [];

  const origin = (baseUrl ?? process.env.BASE_URL ?? '').replace(/\/+$/, '');
  const callbackUrlHint = origin
    ? `${origin}/api${config.webhookPath}`
    : `https://<your-openwa-host>/api${config.webhookPath}`;

  return {
    enabled: config.enabled,
    configured: config.enabled && missing.length === 0,
    missingConfig: config.enabled ? missing : [],
    version: config.version,
    phoneNumberIdConfigured: Boolean(config.phoneNumberId),
    phoneNumberIdMasked: maskId(config.phoneNumberId),
    businessAccountIdConfigured: Boolean(config.businessAccountId),
    businessAccountIdMasked: maskId(config.businessAccountId),
    accessTokenConfigured: Boolean(config.accessToken),
    appSecretConfigured: Boolean(config.appSecret),
    verifyTokenConfigured: Boolean(config.verifyToken),
    webhookPath: config.webhookPath,
    callbackUrlHint,
    coexistenceNote:
      'WhatsApp Coexistence / Embedded Signup require Meta Business verification, eligible numbers, ' +
      'and partner enablement. OpenWA does not automatically migrate or unregister Business App numbers. ' +
      'Do not run the same number on Baileys/whatsapp-web.js while it is connected via Cloud API.',
  };
}

/** Mask a Meta ID: keep last 4 chars. */
export function maskId(value: string | undefined): string | null {
  if (!value) return null;
  if (value.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
}
