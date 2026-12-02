'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, TextInput } from '@/components/ui/controls';
import { staffMfaRenewed, staffRequest } from './client';
import { StaffSignOut } from './session-controls';

interface Contact {
  name: string;
  email: string;
}
interface ActiveSession {
  id: string;
  createdAt: string;
  lastActivity: string;
  expiresAt: string;
  current: boolean;
}

function account(operation: string, input: Record<string, unknown> = {}) {
  return staffRequest('admin', { operation: `account.${operation}`, input });
}

export function StaffAccountPanel({
  supportsMfaRenewal,
}: {
  supportsMfaRenewal: boolean;
}) {
  const router = useRouter();
  const [contact, setContact] = useState<Contact>();
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [recent, setRecent] = useState(false);
  const [available, setAvailable] = useState<boolean>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void (async () => {
      const profile = await account('profile');
      const devices = await account('sessions');
      if (!current) return;
      setAvailable(profile.ok && devices.ok);
      if (profile.ok) {
        const details = profile.contact as Contact | null;
        if (details) setContact(details);
        setRecent(profile.recent === true);
      }
      if (devices.ok && Array.isArray(devices.sessions))
        setSessions(devices.sessions as ActiveSession[]);
    })();
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    const renewed = () => setRecent(true);
    window.addEventListener(staffMfaRenewed, renewed);
    return () => window.removeEventListener(staffMfaRenewed, renewed);
  }, []);

  async function post(event: FormEvent<HTMLFormElement>, operation: string) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form).entries());
    if (
      operation === 'password.change' &&
      fields.next !== fields.confirmation
    ) {
      setNotice('The new passwords must match.');
      return;
    }
    setBusy(true);
    try {
      const result = await account(
        operation,
        operation === 'password.change'
          ? { current: fields.current, next: fields.next }
          : { name: fields.name, email: fields.email },
      );
      if (result.ok && operation === 'password.change') {
        form.reset();
        window.location.replace('/');
      } else
        setNotice(
          result.ok
            ? 'Profile saved.'
            : 'The change was not saved. Verify your details and sign in again if needed.',
        );
      if (result.ok && operation === 'profile.save') router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(session: ActiveSession) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await account('session.revoke', { context: session.id });
      if (result.ok && result.current === true) window.location.replace('/');
      else if (result.ok) {
        setSessions((items) => items.filter(({ id }) => id !== session.id));
        setNotice('Session revoked.');
      } else
        setNotice('The session could not be revoked. Sign in again and retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {available === undefined && (
        <p role="status">Loading account settings.</p>
      )}
      {available === false && (
        <p role="alert">
          Account settings are unavailable. Sign in again to retry.
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {available && (
        <>
          {!recent && (
            <p>
              {supportsMfaRenewal
                ? 'Renew MFA before changing your profile, password, or sessions.'
                : 'Sign in with your authenticator again before changing your profile, password, or sessions.'}
            </p>
          )}
          <div className="staff-account-forms">
            <form
              className="admin-surface admin-directory staff-account-form"
              key={contact?.name ?? 'profile'}
              onSubmit={(event) => void post(event, 'profile.save')}
            >
              <h2 className="admin-card-title">Staff profile</h2>
              <label>
                Full name
                <TextInput
                  name="name"
                  defaultValue={contact?.name}
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </label>
              <label>
                Staff email
                <TextInput
                  name="email"
                  type="email"
                  defaultValue={contact?.email}
                  readOnly={Boolean(contact?.email)}
                  autoComplete="username"
                  required
                />
              </label>
              <Button type="submit" disabled={busy || !recent}>
                Save profile
              </Button>
            </form>
            <form
              className="admin-surface admin-directory staff-account-form"
              onSubmit={(event) => void post(event, 'password.change')}
            >
              <h2 className="admin-card-title">Change password</h2>
              <p>Changing your password signs you out on every device.</p>
              <label>
                Current password
                <TextInput
                  name="current"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                New password
                <TextInput
                  name="next"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  required
                />
              </label>
              <label>
                Confirm new password
                <TextInput
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  required
                />
              </label>
              <Button type="submit" disabled={busy || !recent}>
                Change password
              </Button>
            </form>
          </div>
          <section
            className="admin-surface admin-directory"
            aria-labelledby="active-sessions"
          >
            <div className="admin-card-heading">
              <h2 id="active-sessions" className="admin-card-title">
                Active sessions
              </h2>
              <StaffSignOut all />
            </div>
            <ul className="staff-account-sessions">
              {sessions.map((session) => (
                <li className="admin-record-details" key={session.id}>
                  <h3>{session.current ? 'This session' : 'Staff session'}</h3>
                  <dl className="admin-metrics">
                    <div>
                      <dt>Signed in</dt>
                      <dd>{new Date(session.createdAt).toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Last active</dt>
                      <dd>{new Date(session.lastActivity).toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Expires</dt>
                      <dd>{new Date(session.expiresAt).toLocaleString()}</dd>
                    </div>
                  </dl>
                  <Button
                    variant="secondary"
                    disabled={busy || !recent}
                    onClick={() => void revoke(session)}
                  >
                    {session.current
                      ? 'Sign out of this session'
                      : 'Revoke session'}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
