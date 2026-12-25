import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, createGroup, fetchGroups, type GroupSummary, type User } from '../api';
import { AppHeader } from '../components/AppHeader';
import { Link } from '../router';

interface GroupsPageProps {
  user: User;
  navigate: (to: string) => void;
  onLoggedOut: () => void;
  onSessionExpired: () => void;
}

export function GroupsPage({
  user,
  navigate,
  onLoggedOut,
  onSessionExpired,
}: GroupsPageProps) {
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadGroups = useCallback(() => {
    let cancelled = false;
    setGroups(null);
    setLoadError('');
    fetchGroups().then(
      (list) => {
        if (!cancelled) setGroups(list);
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            onSessionExpired();
            return;
          }
          setLoadError(error.message);
        } else {
          setLoadError('Something went wrong. Try again.');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [onSessionExpired]);

  useEffect(() => loadGroups(), [loadGroups]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setNameError('');
    setFormError('');
    try {
      const group = await createGroup(name);
      navigate(`/groups/${group.id}`);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        setNameError(error.fields?.name ?? '');
        setFormError(error.fields ? '' : error.message);
      } else {
        setFormError('Something went wrong. Try again.');
      }
      setSubmitting(false);
    }
  }

  const hasGroups = groups !== null && groups.length > 0;

  return (
    <div className="app-page">
      <AppHeader user={user} onLoggedOut={onLoggedOut} />
      <main className="app-content" id="main-content" tabIndex={-1}>
        <section className="card" aria-labelledby="groups-title">
          <p className="eyebrow">Groups</p>
          <div className="section-head">
            <h1 id="groups-title" className="title">
              Your groups
            </h1>
            {hasGroups && (
              <button
                type="button"
                className="button-primary button-inline"
                onClick={() => setShowForm((open) => !open)}
                aria-expanded={showForm}
              >
                {showForm ? 'Close' : 'New group'}
              </button>
            )}
          </div>
          <p className="lead lead-tight">Share costs with friends, family, or trip mates.</p>

          {showForm && (
            <form className="form" onSubmit={handleCreate} aria-label="Create a group">
              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="field">
                <label htmlFor="group-name">Group name</label>
                <input
                  id="group-name"
                  name="name"
                  type="text"
                  required
                  maxLength={80}
                  placeholder="Goa Trip"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? 'group-name-error' : undefined}
                />
                {nameError && (
                  <p className="field-error" id="group-name-error">
                    {nameError}
                  </p>
                )}
              </div>
              <button type="submit" className="button-primary" disabled={submitting}>
                {submitting ? 'Creating group…' : 'Create group'}
              </button>
            </form>
          )}

          {!showForm && groups !== null && groups.length === 0 && (
            <div className="empty-state">
              <p className="card-text">
                No groups yet. Create your first group, then invite people with a link.
              </p>
              <button
                type="button"
                className="button-primary"
                onClick={() => setShowForm(true)}
              >
                Create a group
              </button>
            </div>
          )}
        </section>

        {groups === null && !loadError && (
          <section className="card" aria-live="polite">
            <div className="status status-checking" role="status">
              <span className="status-dot" aria-hidden="true" />
              <span>Loading your groups…</span>
            </div>
          </section>
        )}

        {loadError && (
          <section className="card">
            <p className="form-error" role="alert">
              {loadError}
            </p>
            <button type="button" className="button-primary error-retry" onClick={() => loadGroups()}>
              Try again
            </button>
          </section>
        )}

        {hasGroups && (
          <section aria-label="Your groups list">
            <ul className="list">
              {groups.map((group) => (
                <li key={group.id}>
                  <Link to={`/groups/${group.id}`} navigate={navigate} className="list-card">
                    <span className="list-card-title">{group.name}</span>
                    <span className="list-card-meta">
                      {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
