import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  createInvite,
  fetchActiveInvites,
  fetchGroup,
  revokeInvite,
  type ActiveInvite,
  type CreatedInvite,
  type GroupDetails,
  type User,
} from '../api';
import { AppHeader } from '../components/AppHeader';
import { ExpensesPanel } from '../components/ExpensesPanel';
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

  const load = useCallback(() => {
    let cancelled = false;
    setStatus('loading');
    setLoadError('');
    Promise.all([fetchGroup(groupId), fetchActiveInvites(groupId)]).then(
      ([groupData, inviteList]) => {
        if (cancelled) return;
        setGroup(groupData);
        setInvites(inviteList);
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
            setStatus('not-found');
            return;
          }
          setLoadError(error.message);
        } else {
          setLoadError('Something went wrong. Try again.');
        }
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [groupId, onSessionExpired]);

  useEffect(() => load(), [load]);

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
      <div className="app-page ledger-page">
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
      <section className="ledger-section" aria-live="polite" aria-busy="true">
        <div className="status status-checking" role="status">
          <span className="status-dot" aria-hidden="true" />
          <span>Loading the group…</span>
        </div>
      </section>,
    );
  }

  if (status === 'not-found') {
    return shell(
      <section className="ledger-section" aria-labelledby="group-missing-title">
        <h1 id="group-missing-title" className="group-title">
          Group not found
        </h1>
        <p className="section-note">
          This group does not exist, or you are not a member.
        </p>
        <Link to="/groups" navigate={navigate} className="button-secondary button-link">
          Back to your groups
        </Link>
      </section>,
    );
  }

  if (status === 'error' || !group) {
    return shell(
      <section className="ledger-section">
        <p className="form-error" role="alert">
          {loadError || 'Something went wrong. Try again.'}
        </p>
        <button type="button" className="button-primary error-retry" onClick={() => load()}>
          Try again
        </button>
      </section>,
    );
  }

  const createdLink = createdInvite
    ? `${window.location.origin}/join/${createdInvite.token}`
    : '';

  return shell(
    <>
      <header className="group-head">
        <h1 id="group-title" className="group-title">
          {group.name}
        </h1>
        <p className="group-meta">
          {group.members.length === 1 ? '1 member' : `${group.members.length} members`}
        </p>
      </header>

      <ExpensesPanel user={user} group={group} onSessionExpired={onSessionExpired} />

      <section className="ledger-section" aria-labelledby="invites-title">
        <div className="section-head">
          <h2 id="invites-title" className="section-title">
            Invite people
          </h2>
          <button
            type="button"
            className="button-secondary"
            onClick={handleCreateInvite}
            disabled={creating}
          >
            {creating ? 'Creating invite link…' : 'Create invite link'}
          </button>
        </div>
        <p className="section-note">
          For safety, the full link shows only when it is created. The server keeps only a
          hash. Any member can revoke an active link.
        </p>

        {actionError && (
          <p className="form-error" role="alert">
            {actionError}
          </p>
        )}

        {createdInvite && (
          <div className="invite-created" role="status">
            <p className="success-text">
              Invite link created. Share it with anyone you want to add.
            </p>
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
              This full link shows only now. The active links list below shows that it exists,
              and any member can revoke it. It works for several people until{' '}
              {formatDateTime(createdInvite.expiresAt)}.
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
          <ul className="ledger-rows">
            {invites.map((invite) => (
              <li key={invite.id} className="ledger-row invite-row">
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

      <section className="ledger-section" aria-labelledby="members-title">
        <h2 id="members-title" className="section-title">
          Members
        </h2>
        <ul className="ledger-rows member-list-top">
          {group.members.map((member) => (
            <li key={member.id} className="member-row">
              <span className="member-name">
                {member.name}
                {member.id === user.id ? ' (you)' : ''}
              </span>
              <span className="member-email">{member.email}</span>
            </li>
          ))}
        </ul>
      </section>
    </>,
  );
}
