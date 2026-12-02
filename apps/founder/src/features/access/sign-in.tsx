'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { StaffEntryLayout } from '@/components/layout/staff-entry-layout';
import { staffRequest } from './client';

type Stage =
  'password' | 'enroll' | 'apply' | 'verify' | 'recover' | 'redeem' | 'profile';

const stageHeadings: Record<Stage, { title: string; detail: string }> = {
  password: {
    title: 'Sign in',
    detail: 'Have your authenticator ready for the next step.',
  },
  enroll: {
    title: 'Create your staff account',
    detail: 'Enter the code issued to you to set up access.',
  },
  apply: {
    title: 'Apply for staff access',
    detail: 'Share your name and email for staff review.',
  },
  verify: {
    title: 'Verify your identity',
    detail: 'Enter the six-digit code from your authenticator.',
  },
  recover: {
    title: 'Recover access',
    detail: 'Use one of your saved recovery codes.',
  },
  redeem: {
    title: 'Finish setup',
    detail: 'Complete this step to enter the Administration Center.',
  },
  profile: {
    title: 'Complete your staff profile',
    detail: 'Enter the name you use in the Administration Center.',
  },
};

export function StaffSignIn({ entry }: { entry: string }) {
  const [stage, setStage] = useState<Stage>('password');
  const [setupKey, setSetupKey] = useState<string>();
  const [codes, setCodes] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<'closed' | 'invite_only' | 'open'>('closed');
  const [applied, setApplied] = useState(false);
  const passwordStage = stage === 'password' || stage === 'enroll';
  useEffect(() => {
    let current = true;
    void staffRequest('registration-mode', {}, entry).then((result) => {
      if (
        current &&
        result.ok &&
        (result.mode === 'open' || result.mode === 'invite_only')
      )
        setMode(result.mode);
    });
    return () => {
      current = false;
    };
  }, [entry]);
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
      const result = await staffRequest(
        stage,
        stage === 'redeem' ? { acknowledged: codes.length > 0 } : data,
        entry,
      );
      if (stage === 'redeem' && result.profileRequired === true) {
        setCodes([]);
        setStage('profile');
        return;
      }
      if (!result.ok) {
        setFailed(true);
        return;
      }
      setShowPassword(false);
      form.reset();
      if (stage === 'apply') {
        setApplied(true);
        setStage('password');
      } else if (stage === 'redeem' || stage === 'profile') {
        window.location.replace('/');
      } else if (stage === 'verify') {
        setSetupKey(undefined);
        setCodes(result.codes ?? []);
        if (result.codes?.length) setStage('redeem');
        else {
          const next = await staffRequest('redeem', {}, entry);
          if (next.ok) window.location.replace('/');
          else if (next.profileRequired === true) setStage('profile');
          else setStage('redeem');
        }
      } else {
        if (passwordStage) setEmail(data.email ?? '');
        setSetupKey(result.setupKey);
        setStage('verify');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <StaffEntryLayout>
      <section className="staff-access-panel" aria-labelledby="staff-title">
        <h1 id="staff-title">{stageHeadings[stage].title}</h1>
        <p className="staff-entry-detail">{stageHeadings[stage].detail}</p>
        {applied && (
          <p role="status">
            Application received. An authorized staff member can review it and
            send an invitation.
          </p>
        )}
        <form onSubmit={submit} key={stage}>
          {(stage === 'profile' || stage === 'apply') && (
            <label>
              Full name
              <input name="name" autoComplete="name" maxLength={100} required />
            </label>
          )}
          {stage === 'profile' && (
            <>
              <input type="hidden" name="email" value={email} />
            </>
          )}
          {(passwordStage || stage === 'apply') && (
            <>
              <div className="staff-entry-field">
                <input
                  id="staff-entry-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  placeholder=" "
                />
                <label htmlFor="staff-entry-email">Email</label>
              </div>
              {passwordStage && (
                <div className="staff-entry-field staff-entry-password">
                  <input
                    id="staff-entry-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    minLength={stage === 'enroll' ? 15 : undefined}
                    maxLength={128}
                    required
                    placeholder=" "
                    autoComplete={
                      stage === 'enroll' ? 'new-password' : 'current-password'
                    }
                  />
                  <label htmlFor="staff-entry-password">Password</label>
                  <button
                    type="button"
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    onClick={() => setShowPassword((shown) => !shown)}
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" />
                    ) : (
                      <Eye aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
              {stage === 'enroll' && (
                <label>
                  Authorization or invitation code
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
                enroll: 'Create staff account',
                apply: 'Submit application',
                verify: 'Verify authenticator',
                recover: 'Set up a new authenticator',
                redeem: codes.length
                  ? 'Continue'
                  : 'Enter Administration Center',
                profile: 'Complete staff profile',
              }[stage]
            }
          </button>
        </form>
        {stage === 'password' && mode !== 'closed' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setShowPassword(false);
              setStage('enroll');
            }}
          >
            I have an invitation
          </button>
        )}
        {stage === 'password' && mode === 'open' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setApplied(false);
              setStage('apply');
            }}
          >
            Apply for staff access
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
              setShowPassword(false);
              setSetupKey(undefined);
              setCodes([]);
              setFailed(false);
            }}
          >
            Restart sign-in
          </button>
        )}
      </section>
    </StaffEntryLayout>
  );
}
