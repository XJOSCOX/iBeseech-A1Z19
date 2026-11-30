'use client';

import { useState, type FormEvent } from 'react';
import { staffRequest } from './client';

type Stage = 'password' | 'enroll' | 'verify' | 'recover' | 'redeem';

export function StaffSignIn({ entry }: { entry: string }) {
  const [stage, setStage] = useState<Stage>('password');
  const [setupKey, setSetupKey] = useState<string>();
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const passwordStage = stage === 'password' || stage === 'enroll';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries()) as Record<
      string,
      string
    >;
    setBusy(true);
    setFailed(false);
    try {
      const result = await staffRequest(stage, data, entry);
      form.reset();
      if (!result.ok) {
        setFailed(true);
        return;
      }
      if (stage === 'redeem') {
        window.location.replace('/');
      } else if (stage === 'verify') {
        setSetupKey(undefined);
        setCodes(result.codes ?? []);
        if (result.codes?.length) setStage('redeem');
        else {
          const next = await staffRequest('redeem', {}, entry);
          if (next.ok) window.location.replace('/');
          else setStage('redeem');
        }
      } else {
        setSetupKey(result.setupKey);
        setStage('verify');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="staff-access">
      <section className="staff-access-panel" aria-labelledby="staff-title">
        <h1 id="staff-title">Founder Center</h1>
        <form onSubmit={submit} key={stage}>
          {passwordStage && (
            <>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  minLength={stage === 'enroll' ? 15 : undefined}
                  maxLength={128}
                  required
                  autoComplete={
                    stage === 'enroll' ? 'new-password' : 'current-password'
                  }
                />
              </label>
              {stage === 'enroll' && (
                <label>
                  Invitation code
                  <input name="invitation" required autoComplete="off" />
                </label>
              )}
            </>
          )}
          {stage === 'verify' && (
            <>
              {setupKey && (
                <p>
                  Add this key to your authenticator app as a time-based
                  account. <code>{setupKey}</code>
                </p>
              )}
              <label>
                Authenticator code
                <input
                  name="code"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                />
              </label>
            </>
          )}
          {stage === 'recover' && (
            <label>
              Recovery code
              <input name="code" required autoComplete="off" />
            </label>
          )}
          {stage === 'redeem' && codes.length > 0 && (
            <div>
              <p>
                Save these single-use recovery codes in a secure place. Founder
                recovery follows a separate procedure.
              </p>
              <ul>
                {codes.map((code) => (
                  <li key={code}>
                    <code>{code}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {failed && (
            <p role="alert">
              We couldn’t verify this step. Try again or restart sign-in.
            </p>
          )}
          <button type="submit" disabled={busy}>
            {
              {
                password: 'Sign in',
                enroll: 'Accept invitation',
                verify: 'Verify authenticator',
                recover: 'Set up a new authenticator',
                redeem: 'Enter Founder Center',
              }[stage]
            }
          </button>
        </form>
        {stage === 'password' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStage('enroll')}
          >
            I have an invitation
          </button>
        )}
        {stage === 'verify' && !setupKey && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setStage('recover')}
          >
            Use a recovery code
          </button>
        )}
        {stage !== 'password' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setStage('password');
              setSetupKey(undefined);
              setCodes([]);
              setFailed(false);
            }}
          >
            Restart sign-in
          </button>
        )}
      </section>
    </main>
  );
}
