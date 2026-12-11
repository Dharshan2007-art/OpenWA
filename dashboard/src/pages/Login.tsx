import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Languages } from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect';
import { languageOptions, resolveSupportedLanguage, type SupportedLanguage } from '../i18n';
import { authApi } from '../services/api';
import { normalizeDashboardLoginEmail } from '../utils/dashboardLoginEmail';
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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const currentLang = resolveSupportedLanguage(i18n.resolvedLanguage || i18n.language);

  const changeLanguage = (language: SupportedLanguage) => {
    void i18n.changeLanguage(language);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedEmail = normalizeDashboardLoginEmail(email);
    if (!normalizedEmail || !password) {
      setError('Enter your email and password.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const response = await authApi.createEmailSession(normalizedEmail, password);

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

        setPassword('');
        onLogin({
          role: data.role,
          engineType: typeof data.engineType === 'string' ? data.engineType : undefined,
          scoped: data.scoped === true,
          apiKeyId: typeof data.apiKeyId === 'string' && data.apiKeyId.length > 0 ? data.apiKeyId : undefined,
        });
      } else {
        const errorData: { message?: unknown } = await response.json().catch(() => ({}));
        const reason =
          response.status < 500 && typeof errorData.message === 'string' ? errorData.message : '';
        setError(reason || (response.status === 401 ? 'Invalid email or password.' : t('login.connectionError')));
      }
    } catch {
      setError(t('login.connectionError'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-card">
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
          <span className="logo-icon" style={{ width: 'auto', height: 'auto', fontSize: '2.4rem', fontWeight: 800 }}>
            WA
          </span>
        </div>
        <form onSubmit={handleSubmit} className="login-form">
          <div className="input-group">
            <label htmlFor="loginEmail">Email</label>
            <input
              id="loginEmail"
              type="email"
              autoComplete="username"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Enter your email"
              required
            />
          </div>
          <div className="input-group">
            <label htmlFor="loginPassword">Password</label>
            <div className="input-wrapper">
              <input
                id="loginPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
                className={error ? 'error' : ''}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
              />
              <button
                type="button"
                className="toggle-visibility"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            <div className="login-forgot-row">
              <Link to="/forgot-password" className="login-forgot-link">
                Forgot password?
              </Link>
            </div>
          </div>

          {error && (
            <span id="login-error" className="error-message" role="alert">
              {error}
            </span>
          )}

          <button type="submit" className="connect-btn" disabled={isLoading}>
            {isLoading ? t('login.connecting') : 'Login'}
          </button>
        </form>
      </div>
    </div>
  );
}
