import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect';
import { languageOptions, resolveSupportedLanguage, type SupportedLanguage } from '../i18n';
import { authApi } from '../services/api';
import { normalizeDashboardLoginEmail } from '../utils/dashboardLoginEmail';
import { resolvePasswordResetRequestError } from './forgotPasswordErrors';
import './Login.css';

export function ForgotPassword() {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const currentLang = resolveSupportedLanguage(i18n.resolvedLanguage || i18n.language);

  const changeLanguage = (language: SupportedLanguage) => {
    void i18n.changeLanguage(language);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = normalizeDashboardLoginEmail(email);
    if (!normalizedEmail) {
      setError('Enter your email address.');
      return;
    }

    setIsLoading(true);
    setError('');
    setSuccess('');

    try {
      const response = await authApi.requestPasswordReset(normalizedEmail);
      const data: { message?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          resolvePasswordResetRequestError({
            status: response.status,
            message: data.message,
            connectionErrorFallback: t('login.connectionError'),
          }),
        );
        return;
      }
      setSuccess(
        typeof data.message === 'string'
          ? data.message
          : 'If an account exists for this email address, a password reset link will be sent.',
      );
    } catch {
      setError(
        resolvePasswordResetRequestError({
          status: 0,
          networkFailure: true,
          connectionErrorFallback: t('login.connectionError'),
        }),
      );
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
        <h1 className="login-heading">Forgot password</h1>
        <p className="login-subcopy">Enter your email and we will send a reset link if an account exists.</p>
        <form onSubmit={handleSubmit} className="login-form">
          <div className="input-group">
            <label htmlFor="resetEmail">Email address</label>
            <input
              id="resetEmail"
              type="email"
              autoComplete="username"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="Enter your email"
              required
            />
          </div>

          {error && (
            <span className="error-message" role="alert">
              {error}
            </span>
          )}
          {success && (
            <span className="success-message" role="status">
              {success}
            </span>
          )}

          <button type="submit" className="connect-btn" disabled={isLoading}>
            {isLoading ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
        <p className="login-back-row">
          <Link to="/" className="login-forgot-link">
            Back to login
          </Link>
        </p>
      </div>
    </div>
  );
}
