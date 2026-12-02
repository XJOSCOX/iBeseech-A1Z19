'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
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
    <section className="staff-controls">
      <h1>Account and security</h1>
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
          <form
            key={contact?.name ?? 'profile'}
            onSubmit={(event) => void post(event, 'profile.save')}
          >
            <h2>Staff profile</h2>
            <label>
              Full name
              <input
                name="name"
                defaultValue={contact?.name}
                autoComplete="name"
                maxLength={100}
                required
              />
            </label>
            <label>
              Staff email
              <input
                name="email"
                type="email"
                defaultValue={contact?.email}
                readOnly={Boolean(contact?.email)}
                autoComplete="username"
                required
              />
            </label>
            <button disabled={busy || !recent}>Save profile</button>
          </form>
          <form onSubmit={(event) => void post(event, 'password.change')}>
            <h2>Change password</h2>
            <p>Changing your password signs you out on every device.</p>
            <label>
              Current password
              <input
                name="current"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              New password
              <input
                name="next"
                type="password"
                autoComplete="new-password"
                minLength={15}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                name="confirmation"
                type="password"
                autoComplete="new-password"
                minLength={15}
                required
              />
            </label>
            <button disabled={busy || !recent}>Change password</button>
          </form>
          <section aria-label="Active sessions">
            <h2>Active sessions</h2>
            <StaffSignOut all />
            <ul>
              {sessions.map((session) => (
                <li key={session.id}>
                  <p>
                    {session.current ? 'This session' : 'Staff session'} ·
                    Signed in {new Date(session.createdAt).toLocaleString()}
                  </p>
                  <p>
                    Last active{' '}
                    {new Date(session.lastActivity).toLocaleString()} · Expires{' '}
                    {new Date(session.expiresAt).toLocaleString()}
                  </p>
                  <button
                    type="button"
                    disabled={busy || !recent}
                    onClick={() => void revoke(session)}
                  >
                    {session.current
                      ? 'Sign out of this session'
                      : 'Revoke session'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </section>
  );
}
