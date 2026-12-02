'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { Button, TextInput } from '@/components/ui/controls';
import { Modal } from '@/components/ui/overlays';
import { staffMfaRenewed, staffRequest } from './client';

export function MfaRenewal({ remainingMs }: { remainingMs: number }) {
  const [expired, setExpired] = useState(remainingMs <= 0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const title = useId();
  const router = useRouter();

  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), remainingMs);
    return () => window.clearTimeout(timeout);
  }, [remainingMs]);

  async function renew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const code = new FormData(event.currentTarget).get('code');
    try {
      const result = await staffRequest('renew-mfa', { code });
      if (!result.ok) {
        setFailed(true);
        return;
      }
      form.current?.reset();
      dialog.current?.close();
      setExpired(false);
      window.dispatchEvent(new Event(staffMfaRenewed));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {expired && (
        <aside className="mfa-renewal">
          <p>Renew MFA to continue with sensitive actions.</p>
          <Button
            variant="secondary"
            onClick={() => {
              form.current?.reset();
              setFailed(false);
              dialog.current?.showModal();
            }}
          >
            <ShieldCheck aria-hidden="true" />
            Renew MFA
          </Button>
        </aside>
      )}
      <Modal dialogRef={dialog} titleId={title} title="Renew MFA">
        <form className="admin-form" ref={form} onSubmit={renew}>
          <p>
            Enter a new code from your authenticator to continue in this
            session.
          </p>
          <label>
            Authenticator code
            <TextInput
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
          {failed && (
            <p role="alert">
              That code could not be verified. Try a new code or sign in again
              if your session has expired.
            </p>
          )}
          <Button type="submit" disabled={busy}>
            Verify code
          </Button>
        </form>
      </Modal>
    </>
  );
}
