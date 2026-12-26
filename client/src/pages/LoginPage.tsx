import { useState, type FormEvent } from 'react';
import { ApiError, login, type User } from '../api';
import { CoinMascot } from '../components/CoinMascot';
import { HeroCoins, HeroWaves } from '../components/HeroDecor';
import { ThemeToggle } from '../components/ThemeToggle';
import { Brand, ButtonProgress } from '../components/ui';
import { Link } from '../router';

interface LoginPageProps {
  onAuthenticated: (user: User) => void;
  navigate: (to: string) => void;
  nextPath?: string;
}

export function LoginPage({ onAuthenticated, navigate, nextPath }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setFieldErrors({});
    setFormError('');
    try {
      const user = await login({ email, password });
      onAuthenticated(user);
    } catch (error) {
      if (error instanceof ApiError) {
        setFieldErrors(error.fields ?? {});
        setFormError(error.fields ? '' : error.message);
      } else {
        setFormError('Something went wrong. Try again.');
      }
      setSubmitting(false);
    }
  }

  return (
    <main className="page auth-page" id="main-content" tabIndex={-1}>
      <section className="auth-card" aria-labelledby="login-title">
        <header className="auth-hero">
          <HeroCoins />
          <div className="auth-top">
            <Brand className="brand-on-hero" />
            <ThemeToggle className="theme-toggle-on-hero" />
          </div>
          <div className="auth-hero-main">
            <div className="auth-hero-copy">
              <h1 id="login-title" className="title">
                {nextPath ? 'Sign in to join a group' : 'Welcome back'}
              </h1>
              <p className="lead">
                {nextPath
                  ? 'Sign in or create an account to see this invite.'
                  : 'Sign in to see your groups and shared costs.'}
              </p>
            </div>
            <CoinMascot mood="wave" className="auth-mascot" />
          </div>
          <HeroWaves fill="var(--raised)" />
        </header>

        <div className="auth-body">
          <form className="form auth-form" onSubmit={handleSubmit} noValidate>
            {formError && (
              <p className="form-error" role="alert">
                {formError}
              </p>
            )}

            <div className="field">
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
              />
              {fieldErrors.email && (
                <p className="field-error" id="login-email-error">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={fieldErrors.password ? true : undefined}
                aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
              />
              {fieldErrors.password && (
                <p className="field-error" id="login-password-error">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              className="button-primary"
              disabled={submitting}
              aria-busy={submitting || undefined}
            >
              {submitting && <ButtonProgress />}
              <span className="button-label">{submitting ? 'Signing in…' : 'Sign in'}</span>
            </button>
          </form>

          <p className="form-footer">
            New to Settled?{' '}
            <Link
              to={nextPath ? `/signup?next=${encodeURIComponent(nextPath)}` : '/signup'}
              navigate={navigate}
              className="text-link"
            >
              Create an account
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
