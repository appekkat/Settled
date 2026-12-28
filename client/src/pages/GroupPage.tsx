import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  createInvite,
  fetchActiveInvites,
  fetchGroup,
  revokeInvite,
  type ActiveInvite,
  type CreatedInvite,
  type GroupDetails,
  type LiveChangeEvent,
  type User,
} from '../api';
import { AppHeader } from '../components/AppHeader';
import { ExpensesPanel } from '../components/ExpensesPanel';
import { ButtonProgress, SkeletonRows } from '../components/ui';
import { useGroupLive } from '../live';
import { Link } from '../router';

interface GroupPageProps {
  user: User;
  groupId: string;
  navigate: (to: string) => void;
  onLoggedOut: () => void;
  onSessionExpired: () => void;
}

type PageStatus = 'loading' | 'ready' | 'not-found' | 'error';

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function GroupPage({
  user,
  groupId,
  navigate,
  onLoggedOut,
  onSessionExpired,
}: GroupPageProps) {
  const [status, setStatus] = useState<PageStatus>('loading');
  const [group, setGroup] = useState<GroupDetails | null>(null);
  const [invites, setInvites] = useState<ActiveInvite[]>([]);
  const [loadError, setLoadError] = useState('');
  const [createdInvite, setCreatedInvite] = useState<CreatedInvite | null>(null);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [revokingId, setRevokingId] = useState('');
  const [copyMessage, setCopyMessage] = useState('');

  const loadSeq = useRef(0);
  const liveSeq = useRef(0);
  const [liveTick, setLiveTick] = useState(0);
  const [liveEvent, setLiveEvent] = useState<
    (LiveChangeEvent & { seq: number }) | null
  >(null);

  /** showLoading is false for quiet live refreshes: no skeleton and no error flash. */
  const load = useCallback(
    (showLoading: boolean) => {
      const seq = ++loadSeq.current;
      if (showLoading) {
        setStatus('loading');
        setLoadError('');
      }
      Promise.all([fetchGroup(groupId), fetchActiveInvites(groupId)]).then(
        ([groupData, inviteList]) => {
          if (seq !== loadSeq.current) return;
          setGroup(groupData);
          setInvites(inviteList);
          setStatus('ready');
        },
        (error: unknown) => {
          if (seq !== loadSeq.current) return;
          if (error instanceof ApiError) {
            if (error.status === 401) {
              onSessionExpired();
              return;
            }
            if (error.status === 404) {
              if (showLoading) setStatus('not-found');
              return;
            }
            if (showLoading) setLoadError(error.message);
          } else if (showLoading) {
            setLoadError('Something went wrong. Try again.');
          }
          if (showLoading) setStatus('error');
        },
      );
    },
    [groupId, onSessionExpired],
  );

  useEffect(() => {
    load(true);
  }, [load]);

  const handleLiveChange = useCallback(
    (event: LiveChangeEvent) => {
      liveSeq.current += 1;
      setLiveEvent({ ...event, seq: liveSeq.current });
      setLiveTick((tick) => tick + 1);
      load(false);
    },
    [load],
  );

  const handleLiveRefresh = useCallback(() => {
    setLiveTick((tick) => tick + 1);
    load(false);
  }, [load]);

  useGroupLive({
    groupId,
    enabled: status === 'loading' || status === 'ready',
    onChange: handleLiveChange,
    onRefresh: handleLiveRefresh,
    onSessionExpired,
  });

  async function handleCreateInvite() {
    if (creating) return;
    setCreating(true);
    setActionError('');
    setCopyMessage('');
    try {
      const invite = await createInvite(groupId);
      setCreatedInvite(invite);
      setInvites((list) => [
        { id: invite.id, createdAt: invite.createdAt, expiresAt: invite.expiresAt },
        ...list,
      ]);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        setActionError(error.message);
      } else {
        setActionError('Something went wrong. Try again.');
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(inviteId: string) {
    if (revokingId) return;
    setRevokingId(inviteId);
    setActionError('');
    try {
      await revokeInvite(groupId, inviteId);
      setInvites((list) => list.filter((item) => item.id !== inviteId));
      setCreatedInvite((current) => (current?.id === inviteId ? null : current));
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error.status === 404) {
          // The link was already revoked or expired. Refresh the list.
          setInvites((list) => list.filter((item) => item.id !== inviteId));
          setCreatedInvite((current) => (current?.id === inviteId ? null : current));
          setActionError('That invite link is no longer active.');
        } else {
          setActionError(error.message);
        }
      } else {
        setActionError('Something went wrong. Try again.');
      }
    } finally {
      setRevokingId('');
    }
  }

  async function handleCopy() {
    if (!createdInvite) return;
    const link = `${window.location.origin}/join/${createdInvite.token}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopyMessage('Link copied.');
    } catch {
      setCopyMessage('Could not copy. Select the link and copy it.');
    }
  }

  function shell(content: React.ReactNode) {
    return (
      <div className="app-page ledger-page group-shell">
        <AppHeader user={user} onLoggedOut={onLoggedOut} />
        <main className="ledger" id="main-content" tabIndex={-1}>
          <Link to="/groups" navigate={navigate} className="back-link">
            ← All groups
          </Link>
          {content}
        </main>
      </div>
    );
  }

  if (status === 'loading') {
    return shell(
      <div className="group-skeleton" aria-busy="true">
        <span className="sr-only" role="status">
          Loading the group…
        </span>
        <div className="skeleton skeleton-hero" aria-hidden="true" />
        <div className="skeleton skeleton-tabbar" aria-hidden="true" />
        <SkeletonRows rows={4} label="Loading expenses…" />
      </div>,
    );
  }

  if (status === 'not-found') {
    return shell(
      <section className="panel-card tab-section" aria-labelledby="group-missing-title">
        <h1 id="group-missing-title" className="group-title">
          Group not found
        </h1>
        <p className="empty-note">This group does not exist, or you are not a member.</p>
        <Link to="/groups" navigate={navigate} className="button-secondary button-link">
          Back to your groups
        </Link>
      </section>,
    );
  }

  if (status === 'error' || !group) {
    return shell(
      <section className="panel-card tab-section">
        <p className="form-error" role="alert">
          {loadError || 'Something went wrong. Try again.'}
        </p>
        <button type="button" className="button-primary error-retry" onClick={() => load(true)}>
          Try again
        </button>
      </section>,
    );
  }

  const createdLink = createdInvite
    ? `${window.location.origin}/join/${createdInvite.token}`
    : '';

  const inviteSection = (
    <section className="tab-section panel-card" aria-labelledby="invites-title">
      <div className="section-head">
        <h2 id="invites-title" className="section-title">
          Invite people
        </h2>
        <button
          type="button"
          className="button-primary button-small"
          onClick={handleCreateInvite}
          disabled={creating}
          aria-busy={creating || undefined}
        >
          {creating && <ButtonProgress />}
          <span className="button-label">
            {creating ? 'Creating…' : 'Create invite link'}
          </span>
        </button>
      </div>

      {actionError && (
        <p className="form-error stack-top" role="alert">
          {actionError}
        </p>
      )}

      {createdInvite && (
        <div className="invite-created" role="status">
          <p className="success-text">Link ready. Copy it now.</p>
          <label htmlFor="invite-link">Invite link</label>
          <div className="invite-link-row">
            <input
              id="invite-link"
              className="invite-link-input"
              type="text"
              readOnly
              value={createdLink}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              className="button-secondary button-small"
              onClick={handleCopy}
            >
              Copy link
            </button>
          </div>
          <p className="field-hint">
            This link works until {formatDateTime(createdInvite.expiresAt)}.
          </p>
          {copyMessage && (
            <p className="field-hint" role="status">
              {copyMessage}
            </p>
          )}
        </div>
      )}

      <h3 className="subheading">Active invite links</h3>
      {invites.length === 0 ? (
        <p className="empty-note">No active invite links.</p>
      ) : (
        <ul className="invite-list">
          {invites.map((invite) => (
            <li key={invite.id} className="invite-row">
              <span className="invite-meta">
                Created {formatDateTime(invite.createdAt)}
                <br />
                Expires {formatDateTime(invite.expiresAt)}
              </span>
              <button
                type="button"
                className="text-button text-danger"
                onClick={() => handleRevoke(invite.id)}
                disabled={revokingId === invite.id}
                aria-label={`Revoke invite link created ${formatDateTime(invite.createdAt)}`}
              >
                {revokingId === invite.id ? 'Revoking…' : 'Revoke'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return shell(
    <ExpensesPanel
      user={user}
      group={group}
      onSessionExpired={onSessionExpired}
      inviteSection={inviteSection}
      liveTick={liveTick}
      liveEvent={liveEvent}
    />,
  );
}
