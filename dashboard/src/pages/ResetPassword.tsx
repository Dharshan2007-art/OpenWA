import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Languages } from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect';
import { languageOptions, resolveSupportedLanguage, type SupportedLanguage } from '../i18n';
import { authApi } from '../services/api';
import './Login.css';

export function ResetPassword() {
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = useMemo(() => searchParams.get('token')?.trim() || '', [searchParams]);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const currentLang = resolveSupportedLanguage(i18n.resolvedLanguage || i18n.language);

  const changeLanguage = (language: SupportedLanguage) => {
    void i18n.changeLanguage(language);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token) {
        setChecking(false);
        setTokenValid(false);
        setError('This reset link is invalid or has expired');
        return;
      }
      try {
        const response = await authApi.validatePasswordResetToken(token);
        const data: { valid?: unknown } = await response.json().catch(() => ({}));
        if (!cancelled) {
          setTokenValid(response.ok && data.valid === true);
          if (!(response.ok && data.valid === true)) {
            setError('This reset link is invalid or has expired');
          }
        }
      } catch {
        if (!cancelled) {
          setTokenValid(false);
          setError(t('login.connectionError'));
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, t]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setIsLoading(true);
    setError('');
    setSuccess('');

    try {
      const response = await authApi.confirmPasswordReset(token, password, confirmPassword);
      const data: { message?: unknown; ok?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(
          typeof data.message === 'string' ? data.message : 'Unable to reset password. The link may have expired.',
        );
        return;
      }
      setSuccess('Password updated. You can sign in with your new password.');
      setTimeout(() => navigate('/', { replace: true }), 1500);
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
        <h1 className="login-heading">Reset password</h1>

        {checking ? (
          <p className="login-subcopy">Checking reset link…</p>
        ) : !tokenValid ? (
          <>
            {error && (
              <span className="error-message" role="alert">
                {error}
              </span>
            )}
            <p className="login-back-row">
              <Link to="/" className="login-forgot-link">
                Back to login
              </Link>
            </p>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="login-form">
            <div className="input-group">
              <label htmlFor="newPassword">New password</label>
              <div className="input-wrapper">
                <input
                  id="newPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  required
                  minLength={8}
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
            </div>
            <div className="input-group">
              <label htmlFor="confirmPassword">Confirm new password</label>
              <input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                required
                minLength={8}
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

            <button type="submit" className="connect-btn" disabled={isLoading || Boolean(success)}>
              {isLoading ? 'Saving…' : 'Update password'}
            </button>
            <p className="login-back-row">
              <Link to="/" className="login-forgot-link">
                Back to login
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
