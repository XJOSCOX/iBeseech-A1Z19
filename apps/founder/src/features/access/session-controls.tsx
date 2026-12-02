'use client';

import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/controls';
import { StaffEntryLayout } from '@/components/layout/staff-entry-layout';
import { staffRequest } from './client';

export function StaffSignOut({ all = false }: { all?: boolean }) {
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const result = await staffRequest(all ? 'signout-all' : 'signout', {});
      if (result.ok) window.location.replace('/');
      else setNotice('We couldn’t confirm sign-out. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={all ? 'account-sign-out' : 'header-sign-out'}>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void signOut()}
      >
        {!all && <LogOut aria-hidden="true" />}
        <span>{all ? 'Sign out on all devices' : 'Sign out'}</span>
      </Button>
      {notice && (
        <p role="status" className="sign-out-notice">
          {notice}
        </p>
      )}
    </div>
  );
}

export function StaffAccessRequired({ locked = false }: { locked?: boolean }) {
  return (
    <StaffEntryLayout>
      <section className="staff-access-panel">
        <h1>{locked ? 'Workspace locked' : 'Staff sign-in required'}</h1>
        <p className="staff-entry-detail">
          {locked
            ? 'The workspace locked after inactivity. Reopen the private entry link and sign in with your authenticator.'
            : 'Reopen the private entry link and sign in with your authenticator to access the workspace.'}
        </p>
      </section>
    </StaffEntryLayout>
  );
}
