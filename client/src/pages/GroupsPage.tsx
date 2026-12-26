import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, createGroup, fetchGroups, type GroupSummary, type User } from '../api';
import { AppHeader } from '../components/AppHeader';
import { ButtonProgress, SkeletonRows } from '../components/ui';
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

  function closeForm() {
    setShowForm(false);
    setName('');
    setNameError('');
    setFormError('');
  }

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
    <div className="app-page ledger-page">
      <AppHeader user={user} onLoggedOut={onLoggedOut} />
      <main className="ledger" id="main-content" tabIndex={-1}>
        <header className="group-head">
          <div className="section-head">
            <div>
              <h1 id="groups-title" className="group-title">
                Your groups
              </h1>
              <p className="group-meta">Share costs with friends, family, or trip mates.</p>
            </div>
            {hasGroups && !showForm && (
              <button
                type="button"
                className="button-primary"
                onClick={() => setShowForm(true)}
                aria-expanded={false}
              >
                New group
              </button>
            )}
            {hasGroups && showForm && (
              <button
                type="button"
                className="button-secondary"
                onClick={closeForm}
                aria-expanded={true}
              >
                Cancel
              </button>
            )}
          </div>
        </header>

        {showForm && (
          <form className="ledger-form groups-form" onSubmit={handleCreate} aria-label="Create a group" noValidate>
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
            <div className="form-actions">
              <button
                type="submit"
                className="button-primary"
                disabled={submitting}
                aria-busy={submitting || undefined}
              >
                {submitting && <ButtonProgress />}
                <span className="button-label">
                  {submitting ? 'Creating group…' : 'Create group'}
                </span>
              </button>
            </div>
          </form>
        )}

        {groups === null && !loadError && (
          <section className="ledger-section" aria-label="Loading your groups">
            <SkeletonRows rows={4} label="Loading your groups…" />
          </section>
        )}

        {loadError && (
          <section className="ledger-section">
            <p className="form-error" role="alert">
              {loadError}
            </p>
            <button type="button" className="button-primary error-retry" onClick={() => loadGroups()}>
              Try again
            </button>
          </section>
        )}

        {!showForm && groups !== null && groups.length === 0 && (
          <section className="ledger-section empty-groups" aria-label="No groups yet">
            <p className="section-note">
              No groups yet. Create your first group, then invite people with a link.
            </p>
            <button type="button" className="button-primary" onClick={() => setShowForm(true)}>
              Create a group
            </button>
          </section>
        )}

        {hasGroups && (
          <section className="ledger-section groups-list-section" aria-label="Your groups list">
            <ul className="ledger-rows group-list">
              {groups.map((group) => (
                <li key={group.id} className="ledger-row group-row">
                  <Link to={`/groups/${group.id}`} navigate={navigate} className="group-link">
                    <span className="group-link-title">{group.name}</span>
                    <span className="group-link-meta">
                      {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                      <span className="group-link-arrow" aria-hidden="true">
                        →
                      </span>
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
