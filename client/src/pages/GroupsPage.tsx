import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, createGroup, fetchGroups, type GroupSummary, type User } from '../api';
import { AppHeader } from '../components/AppHeader';
import { CoinMascot } from '../components/CoinMascot';
import { MEMBER_COLORS } from '../components/FaceAvatar';
import { HeroCoins, HeroWaves } from '../components/HeroDecor';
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
    <div className="app-page ledger-page groups-shell">
      <AppHeader user={user} onLoggedOut={onLoggedOut} />
      <main className="ledger" id="main-content" tabIndex={-1}>
        <div className="hero-stack">
          <header className="group-hero groups-hero">
            <HeroCoins />
            <div className="groups-hero-main">
              <div className="groups-hero-copy">
                <h1 id="groups-title" className="group-hero-title">
                  Your groups
                </h1>
                <p className="group-hero-meta">
                  Share costs with friends, family, or trip mates.
                </p>
              </div>
              <CoinMascot mood={groups !== null && groups.length === 0 ? 'asleep' : 'wave'} />
            </div>
          </header>
          <HeroWaves />
        </div>

        <div className="groups-body">
          {hasGroups && (
            <div className="groups-toolbar">
              {!showForm && (
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => setShowForm(true)}
                  aria-expanded={false}
                >
                  New group
                </button>
              )}
              {showForm && (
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
          )}

          {showForm && (
            <form
              className="panel-card group-form-card"
              onSubmit={handleCreate}
              aria-label="Create a group"
              noValidate
            >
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
            <section className="panel-card" aria-label="Loading your groups">
              <SkeletonRows rows={4} label="Loading your groups…" />
            </section>
          )}

          {loadError && (
            <section className="panel-card">
              <p className="form-error" role="alert">
                {loadError}
              </p>
              <button
                type="button"
                className="button-primary error-retry"
                onClick={() => loadGroups()}
              >
                Try again
              </button>
            </section>
          )}

          {!showForm && groups !== null && groups.length === 0 && (
            <section className="panel-card empty-state empty-groups" aria-label="No groups yet">
              <CoinMascot mood="asleep" />
              <p className="empty-title">No groups yet.</p>
              <p className="empty-note">Create your first group, then invite people with a link.</p>
              <button type="button" className="button-primary" onClick={() => setShowForm(true)}>
                Create a group
              </button>
            </section>
          )}

          {hasGroups && (
            <section className="groups-section" aria-label="Your groups list">
              <ul className="group-card-list">
                {groups.map((group, index) => (
                  <li key={group.id}>
                    <Link to={`/groups/${group.id}`} navigate={navigate} className="group-card">
                      <span
                        className="group-badge"
                        style={{
                          background: MEMBER_COLORS[index % MEMBER_COLORS.length],
                        }}
                        aria-hidden="true"
                      >
                        {group.name.trim().charAt(0).toUpperCase() || 'G'}
                      </span>
                      <span className="group-card-main">
                        <span className="group-card-title">{group.name}</span>
                        <span className="group-card-meta">
                          {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                        </span>
                      </span>
                      <span className="group-card-arrow" aria-hidden="true">
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="list-end">
                <CoinMascot mood="wave" />
                <p className="list-end-line">That's all your groups.</p>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
