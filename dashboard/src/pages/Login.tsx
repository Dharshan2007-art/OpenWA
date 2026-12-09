import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Languages } from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect';
import { languageOptions, resolveSupportedLanguage, type SupportedLanguage } from '../i18n';
import { authApi } from '../services/api';
import './Login.css';

export interface LoginSessionResult {
  role?: string;
  engineType?: string;
  scoped?: boolean;
  apiKeyId?: string;
}

interface LoginProps {
  onLogin: (session: LoginSessionResult) => void;
}

export function Login({ onLogin }: LoginProps) {
  const { t, i18n } = useTranslation();
  const [apiKey, setApiKey] = useState('');
  const [loginMode, setLoginMode] = useState<'email' | 'key'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const currentLang = resolveSupportedLanguage(i18n.resolvedLanguage || i18n.language);

  const changeLanguage = (language: SupportedLanguage) => {
    void i18n.changeLanguage(language);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const key = apiKey.trim();
    const normalizedEmail = email.trim();

    if (loginMode === 'key' && !key) {
      setError(t('login.apiKeyRequired'));
      return;
    }
    if (loginMode === 'email' && (!normalizedEmail || !password)) {
      setError('Enter your email and password.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const response = loginMode === 'email'
        ? await authApi.createEmailSession(normalizedEmail, password)
        : await authApi.createSession(key);

      if (response.ok) {
        const data: {
          valid?: unknown;
          role?: string;
          engineType?: string;
          scoped?: unknown;
          apiKeyId?: unknown;
        } = await response.json().catch(() => ({}));

        if (data.valid !== true) {
          setError(t('login.connectionError'));
          return;
        }

        setApiKey('');
        setPassword('');
        onLogin({
          role: data.role,
          engineType: typeof data.engineType === 'string' ? data.engineType : undefined,
          scoped: data.scoped === true,
          apiKeyId: typeof data.apiKeyId === 'string' && data.apiKeyId.length > 0 ? data.apiKeyId : undefined,
        });
      } else {
        const errorData: { message?: unknown } = await response.json().catch(() => ({}));
        const reason = response.status < 500 && typeof errorData.message === 'string'
          ? errorData.message
          : '';
        setError(reason || (response.status === 401
          ? (loginMode === 'email' ? 'Invalid email or password.' : t('login.invalidKey'))
          : t('login.connectionError')));
      }
    } catch {
      setError(t('login.connectionError'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-container"><div className="login-card">
        <div className="login-language login-language-top">
        <Languages size={15} />
        <CustomSelect
          value={currentLang}
          onChange={value => changeLanguage(value as SupportedLanguage)}
          options={languageOptions.map(opt => ({ value: opt.value, label: opt.label }))}
          ariaLabel={t('common.language')}
        />
      </div>
        <div className="login-logo">
          <span className="logo-icon" style={{ width: 'auto', height: 'auto', fontSize: '2.4rem', fontWeight: 800 }}>WA</span>
        </div>
<form onSubmit={handleSubmit} className="login-form">
          <div className="input-group">
            <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
              <button type="button" className="connect-btn" disabled={isLoading}
                onClick={() => { setLoginMode('email'); setError(''); }}>
                Email login
              </button>
              <button type="button" className="connect-btn" disabled={isLoading}
                onClick={() => { setLoginMode('key'); setError(''); }}>
                API key
              </button>
            </div>
          </div>

          {loginMode === 'email' ? (
            <>
              <div className="input-group">
                <label htmlFor="loginEmail">Email</label>
                <input id="loginEmail" type="email" autoComplete="username"
                  value={email} onChange={e => setEmail(e.target.value)}
                  placeholder="Enter your email" required />
              </div>
              <div className="input-group">
                <label htmlFor="loginPassword">Password</label>
                <div className="input-wrapper">
                  <input id="loginPassword" type={showKey ? 'text' : 'password'}
                    autoComplete="current-password" value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password" required
                    className={error ? 'error' : ''}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'login-error' : undefined} />
                  <button type="button" className="toggle-visibility"
                    onClick={() => setShowKey(!showKey)}
                    aria-label={showKey ? 'Hide password' : 'Show password'}>
                    {showKey ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="input-group">
              <label htmlFor="apiKey">{t('login.apiKey')}</label>
              <div className="input-wrapper">
                <input id="apiKey" type={showKey ? 'text' : 'password'}
                  value={apiKey} onChange={e => setApiKey(e.target.value)}
                  placeholder={t('login.apiKeyPlaceholder')}
                  className={error ? 'error' : ''}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'login-error' : undefined} />
                <button type="button" className="toggle-visibility"
                  onClick={() => setShowKey(!showKey)}
                  aria-label={showKey ? t('common.hideApiKey') : t('common.showApiKey')}>
                  {showKey ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>
          )}

          {error && <span id="login-error" className="error-message" role="alert">{error}</span>}

          <button type="submit" className="connect-btn" disabled={isLoading}>
            {isLoading ? t('login.connecting') : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
