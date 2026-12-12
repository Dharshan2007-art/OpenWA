import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Cloud, Copy, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { whatsappCloudApi } from '../services/api';
import { copyToClipboard } from '../utils/clipboard';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../hooks/useToast';
import './WhatsAppCloud.css';

export function WhatsAppCloud() {
  const { t } = useTranslation();
  useDocumentTitle(t('cloudApi.title'));
  const toast = useToast();
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testOk, setTestOk] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ['whatsapp-cloud', 'status'],
    queryFn: () => whatsappCloudApi.getStatus(),
  });

  const status = statusQuery.data;

  const copyCallback = useCallback(async () => {
    if (!status?.callbackUrlHint) return;
    const ok = await copyToClipboard(status.callbackUrlHint);
    if (ok) toast.success(t('cloudApi.copied'));
    else toast.error(t('common.copyFailed'));
  }, [status?.callbackUrlHint, toast, t]);

  const runTest = useCallback(async () => {
    setTesting(true);
    setTestError(null);
    setTestOk(null);
    try {
      const result = await whatsappCloudApi.testConnection();
      setTestOk(
        result.displayPhoneNumber
          ? t('cloudApi.testOkWithNumber', { number: result.displayPhoneNumber })
          : t('cloudApi.testOk'),
      );
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('cloudApi.testFailed');
      // Never surface raw tokens if a bad error payload somehow included one.
      setTestError(message.replace(/EAA[A-Za-z0-9]+/g, '[redacted]'));
    } finally {
      setTesting(false);
    }
  }, [t]);

  if (statusQuery.isLoading) {
    return (
      <div className="cloud-api-page cloud-api-loading">
        <Loader2 className="animate-spin" size={24} />
        {t('cloudApi.loading')}
      </div>
    );
  }

  if (statusQuery.isError || !status) {
    return (
      <div className="cloud-api-page">
        <PageHeader title={t('cloudApi.title')} subtitle={t('cloudApi.subtitle')} />
        <p className="cloud-api-error">{t('cloudApi.loadError')}</p>
      </div>
    );
  }

  const enabledPill = status.enabled ? (status.configured ? 'ok' : 'warn') : 'off';

  return (
    <div className="cloud-api-page">
      <PageHeader title={t('cloudApi.title')} subtitle={t('cloudApi.subtitle')} />

      <div className="cloud-api-grid">
        <section className="cloud-api-panel">
          <h2>
            <Cloud size={18} style={{ verticalAlign: 'text-bottom', marginRight: 8 }} />
            {t('cloudApi.statusHeading')}
          </h2>
          <div className="cloud-api-status-row">
            <span className={`cloud-api-pill ${enabledPill}`}>
              <span className="dot" />
              {status.enabled
                ? status.configured
                  ? t('cloudApi.statusEnabledConfigured')
                  : t('cloudApi.statusEnabledIncomplete')
                : t('cloudApi.statusDisabled')}
            </span>
            <span className={`cloud-api-pill ${status.accessTokenConfigured ? 'ok' : 'off'}`}>
              <span className="dot" />
              {t('cloudApi.tokenLabel')}:{' '}
              {status.accessTokenConfigured ? t('cloudApi.configured') : t('cloudApi.missing')}
            </span>
            <span className={`cloud-api-pill ${status.appSecretConfigured ? 'ok' : 'off'}`}>
              <span className="dot" />
              {t('cloudApi.appSecretLabel')}:{' '}
              {status.appSecretConfigured ? t('cloudApi.configured') : t('cloudApi.missing')}
            </span>
            <span className={`cloud-api-pill ${status.verifyTokenConfigured ? 'ok' : 'off'}`}>
              <span className="dot" />
              {t('cloudApi.verifyTokenLabel')}:{' '}
              {status.verifyTokenConfigured ? t('cloudApi.configured') : t('cloudApi.missing')}
            </span>
          </div>

          <dl className="cloud-api-kv">
            <dt>{t('cloudApi.version')}</dt>
            <dd>{status.version}</dd>
            <dt>{t('cloudApi.phoneNumberId')}</dt>
            <dd>{status.phoneNumberIdMasked ?? t('cloudApi.notSet')}</dd>
            <dt>{t('cloudApi.businessAccountId')}</dt>
            <dd>{status.businessAccountIdMasked ?? t('cloudApi.notSet')}</dd>
          </dl>

          {status.missingConfig.length > 0 && (
            <p className="cloud-api-error">
              {t('cloudApi.missingEnv')}: {status.missingConfig.join(', ')}
            </p>
          )}

          <div className="cloud-api-actions">
            <button type="button" className="btn btn-secondary" onClick={() => void statusQuery.refetch()}>
              <RefreshCw size={16} />
              {t('cloudApi.refresh')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!status.configured || testing}
              onClick={() => void runTest()}
            >
              {testing ? <Loader2 className="animate-spin" size={16} /> : <ShieldCheck size={16} />}
              {t('cloudApi.testConnection')}
            </button>
          </div>
          {testOk && <p className="cloud-api-pill ok">{testOk}</p>}
          {testError && <p className="cloud-api-error">{testError}</p>}
        </section>

        <section className="cloud-api-panel">
          <h2>{t('cloudApi.callbackHeading')}</h2>
          <p>{t('cloudApi.callbackHelp')}</p>
          <div className="cloud-api-callback">
            <code>{status.callbackUrlHint}</code>
            <button type="button" className="btn btn-secondary" onClick={() => void copyCallback()}>
              <Copy size={16} />
              {t('cloudApi.copy')}
            </button>
          </div>
        </section>

        <section className="cloud-api-panel">
          <h2>{t('cloudApi.setupHeading')}</h2>
          <ol className="cloud-api-steps">
            <li>{t('cloudApi.setup.step1')}</li>
            <li>{t('cloudApi.setup.step2')}</li>
            <li>{t('cloudApi.setup.step3')}</li>
            <li>{t('cloudApi.setup.step4')}</li>
            <li>{t('cloudApi.setup.step5')}</li>
            <li>{t('cloudApi.setup.step6')}</li>
          </ol>
          <div className="cloud-api-note">{status.coexistenceNote}</div>
          <p style={{ marginTop: '0.75rem' }}>{t('cloudApi.secretsNote')}</p>
        </section>
      </div>
    </div>
  );
}
