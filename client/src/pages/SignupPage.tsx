import { useState, type FormEvent } from 'react';
import { ApiError, signup, type User } from '../api';
import { ThemeToggle } from '../components/ThemeToggle';
import { Brand, ButtonProgress } from '../components/ui';
import { Link } from '../router';

interface SignupPageProps {
  onAuthenticated: (user: User) => void;
  navigate: (to: string) => void;
  nextPath?: string;
}

export function SignupPage({ onAuthenticated, navigate, nextPath }: SignupPageProps) {
  const [name, setName] = useState('');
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
      const user = await signup({ name, email, password });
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
    <main className="page" id="main-content" tabIndex={-1}>
      <section className="auth-sheet" aria-labelledby="signup-title">
        <div className="auth-top">
          <Brand />
          <ThemeToggle />
        </div>

        <h1 id="signup-title" className="title">
          Create your account
        </h1>
        <p className="lead">
          {nextPath
            ? 'Create your account to see this group invite.'
            : 'Split group costs in rupees. Keep every paisa in balance.'}
        </p>

        <form className="form auth-form" onSubmit={handleSubmit}>
          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <div className="field">
            <label htmlFor="signup-name">Name</label>
            <input
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? 'signup-name-error' : undefined}
            />
            {fieldErrors.name && (
              <p className="field-error" id="signup-name-error">
                {fieldErrors.name}
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
            />
            {fieldErrors.email && (
              <p className="field-error" id="signup-email-error">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={fieldErrors.password ? true : undefined}
              aria-describedby={
                fieldErrors.password ? 'signup-password-error' : 'signup-password-hint'
              }
            />
            {fieldErrors.password ? (
              <p className="field-error" id="signup-password-error">
                {fieldErrors.password}
              </p>
            ) : (
              <p className="field-hint" id="signup-password-hint">
                Use 8 characters or more.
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
            <span className="button-label">{submitting ? 'Creating account…' : 'Create account'}</span>
          </button>
        </form>

        <p className="form-footer">
          Already have an account?{' '}
          <Link
            to={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'}
            navigate={navigate}
            className="text-link"
          >
            Sign in
          </Link>
        </p>
      </section>

      <p className="footnote">Your password is stored only as a secure hash.</p>
    </main>
  );
}
