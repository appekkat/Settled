import { useCallback, useEffect, useState } from 'react';
import { fetchCurrentUser, type User } from './api';
import { GroupPage } from './pages/GroupPage';
import { GroupsPage } from './pages/GroupsPage';
import { JoinPage } from './pages/JoinPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { useRouter } from './router';

type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; user: User | null }
  | { status: 'error' };

function groupIdFromPath(pathname: string): string | null {
  const match = /^\/groups\/([^/]+)$/.exec(pathname);
  return match?.[1] ?? null;
}

function joinTokenFromPath(pathname: string): string | null {
  const match = /^\/join\/([^/]+)$/.exec(pathname);
  return match?.[1] ?? null;
}

/** Reads ?next= but accepts only invite paths, so it cannot redirect off the app. */
function safeNext(search: string): string | null {
  const next = new URLSearchParams(search).get('next');
  if (!next) return null;
  const match = /^\/join\/([A-Za-z0-9_-]+)$/.exec(next);
  return match ? next : null;
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        ₹
      </span>
      <p className="eyebrow">Settled</p>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });
  const { pathname, search, navigate } = useRouter();

  const joinToken = joinTokenFromPath(pathname);
  const groupId = groupIdFromPath(pathname);
  const nextFromQuery = safeNext(search);

  const loadSession = useCallback(() => {
    const controller = new AbortController();
    setSession({ status: 'loading' });
    fetchCurrentUser(controller.signal).then(
      (user) => {
        if (!controller.signal.aborted) setSession({ status: 'ready', user });
      },
      () => {
        if (!controller.signal.aborted) setSession({ status: 'error' });
      },
    );
    return controller;
  }, []);

  useEffect(() => {
    const controller = loadSession();
    return () => controller.abort();
  }, [loadSession]);

  const user = session.status === 'ready' ? session.user : null;

  useEffect(() => {
    if (session.status !== 'ready') return;

    if (user) {
      if (pathname === '/' || pathname === '/login' || pathname === '/signup') {
        navigate(nextFromQuery ?? '/groups');
        return;
      }
      if (pathname !== '/groups' && groupId === null && joinToken === null) {
        navigate('/groups');
      }
    } else if (pathname !== '/login' && pathname !== '/signup' && joinToken === null) {
      navigate('/login');
    }
  }, [session.status, user, pathname, nextFromQuery, groupId, joinToken, navigate]);

  const handleAuthenticated = useCallback(
    (nextUser: User) => {
      setSession({ status: 'ready', user: nextUser });
      const target = nextFromQuery ?? (joinToken ? pathname : '/groups');
      navigate(target);
    },
    [navigate, nextFromQuery, joinToken, pathname],
  );

  const handleLoggedOut = useCallback(() => {
    setSession({ status: 'ready', user: null });
    navigate('/login');
  }, [navigate]);

  const handleSessionExpired = useCallback(() => {
    setSession({ status: 'ready', user: null });
    navigate('/login');
  }, [navigate]);

  if (session.status === 'loading') {
    return (
      <main className="page" id="main-content" tabIndex={-1}>
        <section className="card" aria-live="polite" aria-busy="true">
          <Brand />
          <div className="status status-checking" role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>Checking your session…</span>
          </div>
        </section>
      </main>
    );
  }

  if (session.status === 'error') {
    return (
      <main className="page" id="main-content" tabIndex={-1}>
        <section className="card" aria-labelledby="app-title">
          <Brand />
          <h1 id="app-title" className="title">
            Problem reaching Settled
          </h1>
          <p className="lead">The server did not answer. Check your connection and try again.</p>
          <div className="status status-unavailable" role="alert">
            <span className="status-dot" aria-hidden="true" />
            <span>Cannot reach the server or database.</span>
          </div>
          <div className="error-help">
            <button type="button" onClick={() => loadSession()}>
              Try again
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (user) {
    if (pathname === '/' || pathname === '/login' || pathname === '/signup') {
      return null; // The effect above moves signed-in users to the right page.
    }
    if (pathname === '/groups') {
      return (
        <GroupsPage
          user={user}
          navigate={navigate}
          onLoggedOut={handleLoggedOut}
          onSessionExpired={handleSessionExpired}
        />
      );
    }
    if (groupId !== null) {
      return (
        <GroupPage
          user={user}
          groupId={groupId}
          navigate={navigate}
          onLoggedOut={handleLoggedOut}
          onSessionExpired={handleSessionExpired}
        />
      );
    }
    if (joinToken !== null) {
      return (
        <JoinPage
          token={joinToken}
          navigate={navigate}
          onSessionExpired={handleSessionExpired}
        />
      );
    }
    return null;
  }

  if (pathname === '/signup') {
    return (
      <SignupPage
        onAuthenticated={handleAuthenticated}
        navigate={navigate}
        nextPath={nextFromQuery ?? undefined}
      />
    );
  }

  // Signed-out invite links show the sign-in form, then open the invite.
  return (
    <LoginPage
      onAuthenticated={handleAuthenticated}
      navigate={navigate}
      nextPath={joinToken !== null ? pathname : (nextFromQuery ?? undefined)}
    />
  );
}
