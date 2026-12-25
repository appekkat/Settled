import { useState } from 'react';
import { ApiError, logout, type User } from '../api';

interface AppHeaderProps {
  user: User;
  onLoggedOut: () => void;
}

export function AppHeader({ user, onLoggedOut }: AppHeaderProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleLogout() {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await logout();
      onLoggedOut();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      setSubmitting(false);
    }
  }

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="topbar">
        <div className="brand topbar-brand">
        <span className="brand-mark brand-mark-small" aria-hidden="true">
          ₹
        </span>
        <span className="topbar-title">Settled</span>
      </div>
        <div className="topbar-account">
          <span className="topbar-name" title={user.name}>
            {user.name}
          </span>
          <button
            type="button"
            className="link-button"
            onClick={handleLogout}
            disabled={submitting}
          >
            {submitting ? 'Signing out…' : 'Log out'}
          </button>
        </div>
        {error && (
          <p className="form-error topbar-error" role="alert">
            {error}
          </p>
        )}
      </header>
    </>
  );
}
