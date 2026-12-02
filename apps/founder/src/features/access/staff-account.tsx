'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, TextInput } from '@/components/ui/controls';
import { Notice } from '@/components/ui/surfaces';
import {
  WorkspaceTabs,
  WorkspaceTabPanel,
} from '@/components/ui/workspace-tabs';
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

const accountViews = ['Profile', 'Password', 'Sessions'] as const;

export function StaffAccountPanel({
  title,
  description,
  supportsMfaRenewal,
}: {
  title: string;
  description: string;
  supportsMfaRenewal: boolean;
}) {
  const router = useRouter();
  const tabsId = useId();
  const [tab, setTab] = useState<(typeof accountViews)[number]>('Profile');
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
      <div className="settings-workspace">
        <header className="overview-intro">
          <h1 id="account-title">{title}</h1>
          <p>{description}</p>
        </header>
        <WorkspaceTabs
          label="Account sections"
          tabsId={tabsId}
          views={accountViews}
          tab={tab}
          onSelect={setTab}
        />
      </div>
      {available === undefined && (
        <p className="admin-surface" role="status">
          Loading account settings.
        </p>
      )}
      {available === false && (
        <p className="admin-surface" role="alert">
          Account settings are unavailable. Sign in again to retry.
        </p>
      )}
      {notice && (
        <p className="admin-surface" role="status">
          {notice}
        </p>
      )}
      {available && (
        <>
          {!recent && (
            <Notice title="Recent verification required">
              {supportsMfaRenewal
                ? 'Renew MFA before changing your profile, password, or sessions.'
                : 'Sign in with your authenticator again before changing your profile, password, or sessions.'}
            </Notice>
          )}
          <WorkspaceTabPanel
            tabsId={tabsId}
            view="Profile"
            active={tab === 'Profile'}
          >
            <form
              className="admin-surface admin-directory staff-account-form"
              key={contact?.name ?? 'profile'}
              onSubmit={(event) => void post(event, 'profile.save')}
            >
              <div className="admin-card-heading">
                <h2 className="admin-card-title">Staff profile</h2>
              </div>
              <label className="settings-row">
                Full name
                <TextInput
                  name="name"
                  defaultValue={contact?.name}
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </label>
              <label className="settings-row">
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
              <div className="admin-actions settings-form-actions">
                <Button type="submit" disabled={busy || !recent}>
                  Save profile
                </Button>
              </div>
            </form>
          </WorkspaceTabPanel>
          <WorkspaceTabPanel
            tabsId={tabsId}
            view="Password"
            active={tab === 'Password'}
          >
            <form
              className="admin-surface admin-directory staff-account-form"
              onSubmit={(event) => void post(event, 'password.change')}
            >
              <div className="admin-card-heading">
                <div>
                  <h2 className="admin-card-title">Change password</h2>
                  <p className="settings-help">
                    Changing your password signs you out on every device.
                  </p>
                </div>
              </div>
              <label className="settings-row">
                Current password
                <TextInput
                  name="current"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="settings-row">
                New password
                <TextInput
                  name="next"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  required
                />
              </label>
              <label className="settings-row">
                Confirm new password
                <TextInput
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  required
                />
              </label>
              <div className="admin-actions settings-form-actions">
                <Button type="submit" disabled={busy || !recent}>
                  Change password
                </Button>
              </div>
            </form>
          </WorkspaceTabPanel>
          <WorkspaceTabPanel
            tabsId={tabsId}
            view="Sessions"
            active={tab === 'Sessions'}
          >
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
              {!sessions.length && (
                <p className="admin-state">No active sessions.</p>
              )}
              <ul className="staff-account-sessions">
                {sessions.map((session) => (
                  <li className="admin-record-details" key={session.id}>
                    <div className="admin-card-heading">
                      <h3>
                        {session.current ? 'This session' : 'Staff session'}
                      </h3>
                      <Button
                        variant="secondary"
                        disabled={busy || !recent}
                        onClick={() => void revoke(session)}
                      >
                        {session.current
                          ? 'Sign out of this session'
                          : 'Revoke session'}
                      </Button>
                    </div>
                    <dl className="admin-metrics">
                      <div>
                        <dt>Signed in</dt>
                        <dd>{new Date(session.createdAt).toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Last active</dt>
                        <dd>
                          {new Date(session.lastActivity).toLocaleString()}
                        </dd>
                      </div>
                      <div>
                        <dt>Expires</dt>
                        <dd>{new Date(session.expiresAt).toLocaleString()}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            </section>
          </WorkspaceTabPanel>
        </>
      )}
    </>
  );
}
