import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Loader2 } from 'lucide-react';
import {
  geminiAiApi,
  sessionApi,
  type GeminiAiConfig,
  type GeminiKnowledgeItem,
} from '../services/api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../hooks/useToast';
import './GeminiAi.css';

const CLOUD_KEY = 'cloud:default';
/** Dedicated dry-run conversation — never a real WhatsApp customer id. */
const DASHBOARD_TEST_CUSTOMER = 'gemini-dashboard-test';

export function GeminiAi() {
  const { t } = useTranslation();
  useDocumentTitle(t('geminiAi.title'));
  const toast = useToast();
  const queryClient = useQueryClient();

  const [connectionKey, setConnectionKey] = useState(CLOUD_KEY);
  const [draft, setDraft] = useState<Partial<GeminiAiConfig>>({});
  const [saving, setSaving] = useState(false);
  const [testMessage, setTestMessage] = useState('What courses do you offer?');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [knowledgeTitle, setKnowledgeTitle] = useState('');
  const [knowledgeContent, setKnowledgeContent] = useState('');
  const [knowledgeKind, setKnowledgeKind] = useState('faq');
  const [handoverCustomer, setHandoverCustomer] = useState(DASHBOARD_TEST_CUSTOMER);
  const [togglingEnabled, setTogglingEnabled] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['gemini-ai', 'status'],
    queryFn: () => geminiAiApi.getStatus(),
  });

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'gemini-ai'],
    queryFn: () => sessionApi.list(),
  });

  const configQuery = useQuery({
    queryKey: ['gemini-ai', 'config', connectionKey],
    queryFn: () => geminiAiApi.getConfig(connectionKey),
  });

  const knowledgeQuery = useQuery({
    queryKey: ['gemini-ai', 'knowledge', connectionKey],
    queryFn: () => geminiAiApi.listKnowledge(connectionKey),
  });

  const usageQuery = useQuery({
    queryKey: ['gemini-ai', 'usage', connectionKey],
    queryFn: () => geminiAiApi.usage(connectionKey),
  });

  const conversationsQuery = useQuery({
    queryKey: ['gemini-ai', 'conversations', connectionKey],
    queryFn: () => geminiAiApi.listConversations(connectionKey),
  });

  const handoversQuery = useQuery({
    queryKey: ['gemini-ai', 'handovers', connectionKey],
    queryFn: () => geminiAiApi.listHandovers(connectionKey),
  });

  useEffect(() => {
    if (configQuery.data) setDraft(configQuery.data);
  }, [configQuery.data]);

  const connectionOptions = useMemo(() => {
    const sessions = sessionsQuery.data ?? [];
    return [
      { value: CLOUD_KEY, label: 'Meta Cloud API (default)' },
      ...sessions.map(s => ({
        value: `session:${s.id}`,
        label: `Session: ${s.name || s.id}${s.phone ? ` (${s.phone})` : ''}`,
      })),
    ];
  }, [sessionsQuery.data]);

  const saveConfig = useCallback(async () => {
    setSaving(true);
    try {
      await geminiAiApi.updateConfig(connectionKey, {
        enabled: draft.enabled,
        model: draft.model,
        systemInstructions: draft.systemInstructions,
        welcomeMessage: draft.welcomeMessage,
        fallbackMessage: draft.fallbackMessage,
        responseLanguage: draft.responseLanguage,
        maxResponseLength: draft.maxResponseLength,
        responseDelayMs: draft.responseDelayMs,
        temperature: draft.temperature,
        replyPriority: draft.replyPriority,
        maxRepliesPerConversation: draft.maxRepliesPerConversation,
        memoryMessageLimit: draft.memoryMessageLimit,
        businessHours: draft.businessHours ?? null,
      });
      toast.success(t('geminiAi.saved'));
      await queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'config', connectionKey] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('geminiAi.saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [connectionKey, draft, queryClient, t, toast]);

  const toggleConnectionEnabled = useCallback(async () => {
    if (togglingEnabled) return;
    const current = Boolean(draft.enabled);
    const next = !current;
    setTogglingEnabled(true);
    try {
      const saved = await geminiAiApi.updateConfig(connectionKey, { enabled: next });
      setDraft(d => ({ ...d, enabled: Boolean(saved.enabled) }));
      toast.success(t('geminiAi.saved'));
      await queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'config', connectionKey] });
    } catch (err) {
      // Keep the previous enabled value — never flip the button on a failed save.
      toast.error(err instanceof Error ? err.message : t('geminiAi.saveFailed'));
    } finally {
      setTogglingEnabled(false);
    }
  }, [connectionKey, draft.enabled, queryClient, t, toast, togglingEnabled]);

  const runTest = useCallback(async () => {
    setTestResult(null);
    setTestError(null);
    try {
      const result = await geminiAiApi.test(connectionKey, testMessage, DASHBOARD_TEST_CUSTOMER);
      if (!result.ok) {
        setTestError(result.error || t('geminiAi.testFailed'));
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'usage', connectionKey] }),
          queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'conversations', connectionKey] }),
        ]);
        return;
      }
      setTestResult(result.text || '');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'usage', connectionKey] }),
        queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'conversations', connectionKey] }),
      ]);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : t('geminiAi.testFailed'));
    }
  }, [connectionKey, queryClient, t, testMessage]);

  const addKnowledge = useCallback(async () => {
    try {
      await geminiAiApi.createKnowledge(connectionKey, {
        kind: knowledgeKind,
        title: knowledgeTitle,
        content: knowledgeContent,
      });
      setKnowledgeTitle('');
      setKnowledgeContent('');
      toast.success(t('geminiAi.knowledgeAdded'));
      await queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'knowledge', connectionKey] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('geminiAi.saveFailed'));
    }
  }, [connectionKey, knowledgeContent, knowledgeKind, knowledgeTitle, queryClient, t, toast]);

  const removeKnowledge = useCallback(
    async (item: GeminiKnowledgeItem) => {
      await geminiAiApi.deleteKnowledge(item.id);
      await queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'knowledge', connectionKey] });
    },
    [connectionKey, queryClient],
  );

  const setHandover = useCallback(
    async (state: 'bot' | 'human' | 'paused') => {
      if (!handoverCustomer.trim()) {
        toast.error(t('geminiAi.customerRequired'));
        return;
      }
      await geminiAiApi.setHandover(connectionKey, {
        customerKey: handoverCustomer.trim(),
        state,
      });
      toast.success(t('geminiAi.handoverUpdated'));
      await queryClient.invalidateQueries({ queryKey: ['gemini-ai', 'handovers', connectionKey] });
    },
    [connectionKey, handoverCustomer, queryClient, t, toast],
  );

  if (statusQuery.isLoading) {
    return (
      <div className="gemini-ai-page gemini-ai-loading">
        <Loader2 className="animate-spin" size={24} />
        {t('geminiAi.loading')}
      </div>
    );
  }

  const status = statusQuery.data;
  const envPill = status?.envEnabled ? (status.apiKeyConfigured ? 'ok' : 'warn') : 'off';

  return (
    <div className="gemini-ai-page">
      <PageHeader title={t('geminiAi.title')} subtitle={t('geminiAi.subtitle')} />

      <section className="gemini-ai-panel">
        <h2>
          <Bot size={16} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} />
          {t('geminiAi.statusHeading')}
        </h2>
        <div className="gemini-ai-status-row">
          <span className={`gemini-ai-pill ${envPill}`}>
            {status?.envEnabled ? t('geminiAi.envOn') : t('geminiAi.envOff')}
          </span>
          <span className={`gemini-ai-pill ${status?.apiKeyConfigured ? 'ok' : 'warn'}`}>
            {status?.apiKeyConfigured ? t('geminiAi.keyConfigured') : t('geminiAi.keyMissing')}
          </span>
          <span className="gemini-ai-pill">{status?.defaultModel}</span>
        </div>
        <p className="gemini-ai-muted">{t('geminiAi.keyNeverShown')}</p>
        {!status?.envEnabled && <p className="gemini-ai-error">{t('geminiAi.enableEnvHint')}</p>}
        {status?.envEnabled && !status.apiKeyConfigured && (
          <p className="gemini-ai-error">{t('geminiAi.setKeyHint')}</p>
        )}
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.connectionHeading')}</h2>
        <div className="gemini-ai-field">
          <label htmlFor="geminiConnection">{t('geminiAi.connectionLabel')}</label>
          <select
            id="geminiConnection"
            value={connectionKey}
            onChange={e => setConnectionKey(e.target.value)}
          >
            {connectionOptions.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.configHeading')}</h2>
        {configQuery.isLoading ? (
          <Loader2 className="animate-spin" size={18} />
        ) : (
          <>
            <div className="gemini-ai-field gemini-ai-enable-field">
              <span className="gemini-ai-enable-label">{t('geminiAi.enabledForConnection')}</span>
              <button
                type="button"
                className={`gemini-ai-enable-btn ${draft.enabled ? 'is-enabled' : 'is-disabled'}`}
                disabled={togglingEnabled || configQuery.isFetching}
                aria-busy={togglingEnabled}
                aria-pressed={Boolean(draft.enabled)}
                onClick={() => void toggleConnectionEnabled()}
              >
                {togglingEnabled ? (
                  <>
                    <Loader2 className="animate-spin" size={14} /> {t('geminiAi.saving')}
                  </>
                ) : draft.enabled ? (
                  '✓ Enable'
                ) : (
                  '✕ Disable'
                )}
              </button>
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiModel">{t('geminiAi.model')}</label>
              <input
                id="geminiModel"
                value={draft.model ?? ''}
                placeholder={status?.defaultModel}
                onChange={e => setDraft(d => ({ ...d, model: e.target.value || null }))}
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiPriority">{t('geminiAi.replyPriority')}</label>
              <select
                id="geminiPriority"
                value={draft.replyPriority ?? 'rules_then_ai'}
                onChange={e =>
                  setDraft(d => ({
                    ...d,
                    replyPriority: e.target.value as GeminiAiConfig['replyPriority'],
                  }))
                }
              >
                <option value="rules_then_ai">Rules then AI</option>
                <option value="ai_then_rules">AI then rules</option>
                <option value="rules_only">Rules only</option>
                <option value="ai_only">AI only</option>
              </select>
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiInstructions">{t('geminiAi.systemInstructions')}</label>
              <textarea
                id="geminiInstructions"
                value={draft.systemInstructions ?? ''}
                onChange={e => setDraft(d => ({ ...d, systemInstructions: e.target.value }))}
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiFallback">{t('geminiAi.fallbackMessage')}</label>
              <textarea
                id="geminiFallback"
                value={draft.fallbackMessage ?? ''}
                onChange={e => setDraft(d => ({ ...d, fallbackMessage: e.target.value }))}
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiLang">{t('geminiAi.responseLanguage')}</label>
              <input
                id="geminiLang"
                value={draft.responseLanguage ?? 'auto'}
                onChange={e => setDraft(d => ({ ...d, responseLanguage: e.target.value }))}
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiMaxLen">{t('geminiAi.maxResponseLength')}</label>
              <input
                id="geminiMaxLen"
                type="number"
                value={draft.maxResponseLength ?? 800}
                onChange={e =>
                  setDraft(d => ({ ...d, maxResponseLength: Number.parseInt(e.target.value, 10) }))
                }
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiDelay">{t('geminiAi.responseDelayMs')}</label>
              <input
                id="geminiDelay"
                type="number"
                value={draft.responseDelayMs ?? 0}
                onChange={e =>
                  setDraft(d => ({ ...d, responseDelayMs: Number.parseInt(e.target.value, 10) }))
                }
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiTemp">{t('geminiAi.temperature')}</label>
              <input
                id="geminiTemp"
                type="number"
                step="0.1"
                min={0}
                max={2}
                value={draft.temperature ?? ''}
                onChange={e =>
                  setDraft(d => ({
                    ...d,
                    temperature: e.target.value === '' ? null : Number.parseFloat(e.target.value),
                  }))
                }
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiMaxReplies">{t('geminiAi.maxReplies')}</label>
              <input
                id="geminiMaxReplies"
                type="number"
                value={draft.maxRepliesPerConversation ?? 20}
                onChange={e =>
                  setDraft(d => ({
                    ...d,
                    maxRepliesPerConversation: Number.parseInt(e.target.value, 10),
                  }))
                }
              />
            </div>
            <div className="gemini-ai-field">
              <label htmlFor="geminiMemory">{t('geminiAi.memoryLimit')}</label>
              <input
                id="geminiMemory"
                type="number"
                value={draft.memoryMessageLimit ?? 12}
                onChange={e =>
                  setDraft(d => ({
                    ...d,
                    memoryMessageLimit: Number.parseInt(e.target.value, 10),
                  }))
                }
              />
            </div>
            <div className="gemini-ai-actions">
              <button type="button" className="primary" disabled={saving} onClick={() => void saveConfig()}>
                {saving ? t('geminiAi.saving') : t('geminiAi.save')}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.knowledgeHeading')}</h2>
        <div className="gemini-ai-field">
          <label htmlFor="kKind">{t('geminiAi.knowledgeKind')}</label>
          <select id="kKind" value={knowledgeKind} onChange={e => setKnowledgeKind(e.target.value)}>
            {['business', 'faq', 'product', 'pricing', 'course', 'admission', 'contact', 'hours', 'other'].map(
              k => (
                <option key={k} value={k}>
                  {k}
                </option>
              ),
            )}
          </select>
        </div>
        <div className="gemini-ai-field">
          <label htmlFor="kTitle">{t('geminiAi.knowledgeTitle')}</label>
          <input id="kTitle" value={knowledgeTitle} onChange={e => setKnowledgeTitle(e.target.value)} />
        </div>
        <div className="gemini-ai-field">
          <label htmlFor="kContent">{t('geminiAi.knowledgeContent')}</label>
          <textarea
            id="kContent"
            value={knowledgeContent}
            onChange={e => setKnowledgeContent(e.target.value)}
          />
        </div>
        <div className="gemini-ai-actions">
          <button type="button" className="primary" onClick={() => void addKnowledge()}>
            {t('geminiAi.addKnowledge')}
          </button>
        </div>
        <ul className="gemini-ai-list" style={{ marginTop: '0.75rem' }}>
          {(knowledgeQuery.data ?? []).map(item => (
            <li key={item.id}>
              <div>
                <strong>
                  [{item.kind}] {item.title}
                </strong>
                <div className="gemini-ai-muted">{item.content.slice(0, 160)}</div>
              </div>
              <button type="button" onClick={() => void removeKnowledge(item)}>
                {t('common.delete')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.testHeading')}</h2>
        <p className="gemini-ai-muted">{t('geminiAi.testCustomerHint')}</p>
        <div className="gemini-ai-field">
          <label htmlFor="testMsg">{t('geminiAi.testMessage')}</label>
          <textarea id="testMsg" value={testMessage} onChange={e => setTestMessage(e.target.value)} />
        </div>
        <div className="gemini-ai-actions">
          <button type="button" className="primary" onClick={() => void runTest()}>
            {t('geminiAi.runTest')}
          </button>
        </div>
        {testError && <p className="gemini-ai-error">{testError}</p>}
        {testResult && <pre className="gemini-ai-muted">{testResult}</pre>}
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.usageHeading')}</h2>
        <div className="gemini-ai-usage">
          {Object.entries(usageQuery.data?.summary ?? {}).map(([k, v]) => (
            <span key={k} className="gemini-ai-pill">
              {k}: {v}
            </span>
          ))}
          {!usageQuery.data?.summary || Object.keys(usageQuery.data.summary).length === 0 ? (
            <span className="gemini-ai-muted">{t('geminiAi.noUsage')}</span>
          ) : null}
        </div>
        {(usageQuery.data?.recent?.length ?? 0) > 0 ? (
          <ul className="gemini-ai-list" style={{ marginTop: '0.75rem' }}>
            {usageQuery.data!.recent.slice(0, 10).map(ev => (
              <li key={ev.id}>
                <div>
                  <strong>
                    {ev.kind}
                    {ev.model ? ` · ${ev.model}` : ''}
                    {ev.customerKey ? ` · ${ev.customerKey}` : ''}
                  </strong>
                  <div className="gemini-ai-muted">
                    {ev.latencyMs != null ? `${ev.latencyMs}ms` : '—'}
                    {ev.promptChars != null ? ` · in ${ev.promptChars}` : ''}
                    {ev.outputChars != null ? ` · out ${ev.outputChars}` : ''}
                    {ev.createdAt ? ` · ${new Date(ev.createdAt).toLocaleString()}` : ''}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.handoverHeading')}</h2>
        <div className="gemini-ai-field">
          <label htmlFor="handoverCustomer">{t('geminiAi.customerKey')}</label>
          <input
            id="handoverCustomer"
            value={handoverCustomer}
            onChange={e => setHandoverCustomer(e.target.value)}
            placeholder="chatId or wa_id"
          />
        </div>
        <div className="gemini-ai-actions">
          <button type="button" onClick={() => void setHandover('human')}>
            {t('geminiAi.takeOver')}
          </button>
          <button type="button" onClick={() => void setHandover('paused')}>
            {t('geminiAi.pause')}
          </button>
          <button type="button" className="primary" onClick={() => void setHandover('bot')}>
            {t('geminiAi.resumeAi')}
          </button>
        </div>
        <ul className="gemini-ai-list" style={{ marginTop: '0.75rem' }}>
          {(handoversQuery.data ?? []).map(h => (
            <li key={h.id}>
              <span>
                {h.customerKey} — {h.state}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="gemini-ai-panel">
        <h2>{t('geminiAi.conversationsHeading')}</h2>
        <ul className="gemini-ai-list">
          {(conversationsQuery.data ?? []).slice(0, 30).map(c => (
            <li key={c.id}>
              <div>
                <strong>
                  {c.role} · {c.customerKey}
                </strong>
                <div className="gemini-ai-muted">{c.content.slice(0, 200)}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default GeminiAi;
