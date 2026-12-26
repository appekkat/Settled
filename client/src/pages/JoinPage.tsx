import { useCallback, useEffect, useState } from 'react';
import { ApiError, acceptInvite, fetchInvitePreview, type InvitePreview } from '../api';
import { CoinMascot, type CoinMood } from '../components/CoinMascot';
import { HeroCoins, HeroWaves } from '../components/HeroDecor';
import { ThemeToggle } from '../components/ThemeToggle';
import { Brand, ButtonProgress, SkeletonRows } from '../components/ui';
import { Link } from '../router';

interface JoinPageProps {
  token: string;
  navigate: (to: string) => void;
  onSessionExpired: () => void;
}

type JoinStatus = 'loading' | 'ready' | 'invalid' | 'error';

export function JoinPage({ token, navigate, onSessionExpired }: JoinPageProps) {
  const [status, setStatus] = useState<JoinStatus>('loading');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorMessage('');
    fetchInvitePreview(token).then(
      (data) => {
        if (cancelled) return;
        setPreview(data);
        setStatus('ready');
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            onSessionExpired();
            return;
          }
          if (error.status === 404) {
            setStatus('invalid');
            return;
          }
          setErrorMessage(error.message);
        } else {
          setErrorMessage('Something went wrong. Try again.');
        }
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, onSessionExpired]);

  useEffect(() => load(), [load]);

  async function handleJoin() {
    if (joining) return;
    setJoining(true);
    setJoinError('');
    try {
      const accepted = await acceptInvite(token);
      navigate(`/groups/${accepted.group.id}`);
    } catch (error) {
      setJoining(false);
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error.status === 404) {
          setStatus('invalid');
          return;
        }
        setJoinError(error.message);
      } else {
        setJoinError('Something went wrong. Try again.');
      }
    }
  }

  const heading =
    status === 'loading'
      ? 'Group invite'
      : status === 'invalid'
        ? 'Invite link not valid'
        : status === 'error'
          ? 'Cannot check this invite'
          : preview
            ? `Join ${preview.groupName}`
            : 'Group invite';
  const mood: CoinMood = status === 'invalid' ? 'asleep' : status === 'error' ? 'worried' : 'wave';

  return (
    <main className="page auth-page" id="main-content" tabIndex={-1}>
      <section
        className="auth-card"
        aria-labelledby="join-title"
        aria-busy={status === 'loading' || undefined}
      >
        <header className="auth-hero">
          <HeroCoins />
          <div className="auth-top">
            <Brand className="brand-on-hero" />
            <ThemeToggle className="theme-toggle-on-hero" />
          </div>
          <div className="auth-hero-main">
            <div className="auth-hero-copy">
              <h1 id="join-title" className="title">
                {heading}
              </h1>
              {status === 'ready' && preview && (
                <p className="lead">
                  You were invited to join this group. Join to see its members and start sharing
                  costs.
                </p>
              )}
              {status === 'invalid' && (
                <p className="lead">
                  This invite link has expired or was revoked. Ask a group member for a new link.
                </p>
              )}
            </div>
            <CoinMascot mood={mood} className="auth-mascot" />
          </div>
          <HeroWaves fill="var(--raised)" />
        </header>

        <div className="auth-body">
          {status === 'loading' && (
            <SkeletonRows rows={3} label="Checking this invite link…" />
          )}

          {status === 'invalid' && (
            <div className="button-stack">
              <Link to="/groups" navigate={navigate} className="button-primary button-link">
                Go to your groups
              </Link>
            </div>
          )}

          {status === 'error' && (
            <>
              <p className="form-error" role="alert">
                {errorMessage || 'Something went wrong. Try again.'}
              </p>
              <div className="error-help">
                <button type="button" className="button-primary" onClick={() => load()}>
                  Try again
                </button>
              </div>
            </>
          )}

          {status === 'ready' && preview && (
            <>
              {joinError && (
                <p className="form-error" role="alert">
                  {joinError}
                </p>
              )}
              <div className="button-stack">
                <button
                  type="button"
                  className="button-primary"
                  onClick={handleJoin}
                  disabled={joining}
                  aria-busy={joining || undefined}
                >
                  {joining && <ButtonProgress />}
                  <span className="button-label">{joining ? 'Joining…' : 'Join group'}</span>
                </button>
                <Link to="/groups" navigate={navigate} className="button-secondary button-link">
                  Not now
                </Link>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
