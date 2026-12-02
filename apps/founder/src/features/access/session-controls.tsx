'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { staffRequest } from './client';

export function StaffSessionControls({ canInvite }: { canInvite: boolean }) {
  const [notice, setNotice] = useState('');
  const [invitation, setInvitation] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function signOut(all: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await staffRequest(all ? 'signout-all' : 'signout', {});
      if (result.ok) window.location.replace('/');
      else setNotice('We couldn’t confirm sign-out. Try again.');
    } finally {
      setBusy(false);
    }
  }
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setInvitation(undefined);
    const form = event.currentTarget;
    try {
      const result = await staffRequest(
        'invite',
        Object.fromEntries(new FormData(form).entries()) as Record<
          string,
          string
        >,
      );
      if (result.ok && result.invitation) {
        setInvitation(result.invitation);
        setNotice(
          'Invitation created. Share the code privately with the intended staff member.',
        );
        form.reset();
      } else
        setNotice(
          'Invitation unavailable. Sign in again and check your authority.',
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="staff-access-panel staff-controls"
      aria-label="Staff access"
    >
      <h2>Staff access</h2>
      <Link href="/account">Account and security</Link>
      <button type="button" disabled={busy} onClick={() => void signOut(false)}>
        Sign out
      </button>
      <button type="button" disabled={busy} onClick={() => void signOut(true)}>
        Sign out on all devices
      </button>
      {canInvite && (
        <form onSubmit={invite}>
          <label>
            Staff email
            <input name="email" type="email" required />
          </label>
          <label>
            Role
            <select name="role" defaultValue="reviewer">
              <option value="reviewer">Reviewer</option>
              <option value="moderator">Moderator</option>
              <option value="administrator">Administrator</option>
            </select>
          </label>
          <button type="submit" disabled={busy}>
            Create staff invitation
          </button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
      {invitation && <code aria-label="Invitation code">{invitation}</code>}
    </section>
  );
}

export function StaffAccessRequired({ locked = false }: { locked?: boolean }) {
  return (
    <main className="staff-access">
      <section className="staff-access-panel">
        <h1>{locked ? 'Workspace locked' : 'Staff sign-in required'}</h1>
        <p>
          {locked
            ? 'The workspace locked after inactivity. Reopen the private entry link and sign in with your authenticator.'
            : 'Reopen the private entry link and sign in with your authenticator to access the workspace.'}
        </p>
      </section>
    </main>
  );
}
