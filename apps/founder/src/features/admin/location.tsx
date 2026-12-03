'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { Button, Checkbox, Select, TextInput } from '@/components/ui/controls';
import {
  WorkspaceTabPanel,
  WorkspaceTabs,
} from '@/components/ui/workspace-tabs';
import { command, items, obj, Status, useAdmin, when } from './shared';

const modes = {
  ask: 'Ask me when I travel',
  current: 'Use Current location',
  home: 'Use Home location',
} as const;
type Mode = keyof typeof modes;
const tiers = ['free', 'gold', 'platinum'] as const;
const tierLabels = {
  free: 'Free',
  gold: 'Gold',
  platinum: 'Platinum',
} as const;
type Tier = (typeof tiers)[number];
type RefreshRule = {
  automatic: boolean;
  manual: boolean;
  unlimited: boolean;
  shared: boolean;
  automaticMinutes: number;
  manualMinutes: number;
};
type Policy = {
  acquisitionSeconds: number;
  recoveryRetries: number;
  membershipRefresh: Record<Tier, RefreshRule>;
  recentEvidenceMinutes: number;
  travelMiles: number;
  coldLaunch: boolean;
  travelDetection: boolean;
  recoverableRetry: boolean;
  defaultMode: Mode;
  backgroundTracking: false;
};
type Draft = { version: number; base_revision: number; settings: Policy };
type LocationState = {
  revision: number;
  settings: Policy;
  draft: Draft | null;
  canEdit: boolean;
  canPublish: boolean;
};
type Version = {
  revision: number;
  action: string;
  recorded_at: string;
  source_revision: number | null;
};
const views = ['Current policy', 'Draft and preview', 'History'] as const;
type View = (typeof views)[number];
const switches = [
  ['travelDetection', 'Detect significant travel automatically'],
  ['recoverableRetry', 'Retry recoverable acquisition failures'],
] as const;

function mode(value: unknown): value is Mode {
  return value === 'ask' || value === 'current' || value === 'home';
}

function readRefreshRule(value: unknown): RefreshRule | undefined {
  const row = obj(value);
  if (
    typeof row.automatic !== 'boolean' ||
    typeof row.manual !== 'boolean' ||
    typeof row.unlimited !== 'boolean' ||
    typeof row.shared !== 'boolean' ||
    typeof row.automaticMinutes !== 'number' ||
    typeof row.manualMinutes !== 'number'
  )
    return undefined;
  return {
    automatic: row.automatic,
    manual: row.manual,
    unlimited: row.unlimited,
    shared: row.shared,
    automaticMinutes: row.automaticMinutes,
    manualMinutes: row.manualMinutes,
  };
}

function readPolicy(value: unknown): Policy | undefined {
  const row = obj(value);
  if (
    typeof row.recentEvidenceMinutes !== 'number' ||
    typeof row.travelMiles !== 'number' ||
    !mode(row.defaultMode) ||
    row.backgroundTracking !== false ||
    typeof row.coldLaunch !== 'boolean' ||
    typeof row.travelDetection !== 'boolean' ||
    typeof row.recoverableRetry !== 'boolean'
  )
    return undefined;
  const refresh = obj(row.membershipRefresh);
  const free = readRefreshRule(refresh.free);
  const gold = readRefreshRule(refresh.gold);
  const platinum = readRefreshRule(refresh.platinum);
  if (
    !free ||
    !gold ||
    !platinum ||
    typeof row.acquisitionSeconds !== 'number' ||
    typeof row.recoveryRetries !== 'number'
  )
    return undefined;
  return {
    acquisitionSeconds: row.acquisitionSeconds,
    recoveryRetries: row.recoveryRetries,
    membershipRefresh: { free, gold, platinum },
    recentEvidenceMinutes: row.recentEvidenceMinutes,
    travelMiles: row.travelMiles,
    defaultMode: row.defaultMode,
    backgroundTracking: false,
    coldLaunch: row.coldLaunch,
    travelDetection: row.travelDetection,
    recoverableRetry: row.recoverableRetry,
  };
}

export function OnboardingLocationDefault() {
  const result = useAdmin('location.state', {}, 0);
  const policy = result?.ok ? readPolicy(result.settings) : undefined;
  return (
    <div className="admin-surface">
      <h2>Location setup</h2>
      <p>
        {policy ? (
          <>
            The published default for members without a saved Dating mode is{' '}
            <strong>{modes[policy.defaultMode]}</strong>.
          </>
        ) : (
          'New members use the published Dating mode when they have no saved choice.'
        )}{' '}
        Edit refresh, travel detection and the default in{' '}
        <Link href="/location">Location Management</Link>.
      </p>
    </div>
  );
}

function PolicySummary({ policy }: { policy: Policy }) {
  return (
    <dl className="onboarding-settings-grid">
      <div>
        <dt>Recent evidence window</dt>
        <dd>{policy.recentEvidenceMinutes} minutes</dd>
      </div>
      <div>
        <dt>Significant travel threshold</dt>
        <dd>{policy.travelMiles} miles</dd>
      </div>
      <div>
        <dt>Default Dating mode</dt>
        <dd>{modes[policy.defaultMode]}</dd>
      </div>
      <div>
        <dt>Acquisition timeout</dt>
        <dd>{policy.acquisitionSeconds} seconds</dd>
      </div>
      <div>
        <dt>Recovery retries per request</dt>
        <dd>{policy.recoverableRetry ? policy.recoveryRetries : 0}</dd>
      </div>
      {tiers.map((tier) => {
        const rule = policy.membershipRefresh[tier];
        return (
          <div key={tier}>
            <dt>{tierLabels[tier]} refresh</dt>
            <dd>
              {rule.automatic ? 'Cold launch enabled' : 'Cold launch off'}
            </dd>
            <dd>
              {rule.manual ? 'Manual refresh enabled' : 'Manual refresh off'}
            </dd>
            <dd>
              {rule.unlimited
                ? 'Unlimited'
                : 'Automatic after ' +
                  rule.automaticMinutes +
                  ' min · Manual after ' +
                  rule.manualMinutes +
                  ' min · ' +
                  (rule.shared ? 'Shared allowance' : 'Separate allowances')}
            </dd>
          </div>
        );
      })}
      {switches.map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{policy[key] ? 'On' : 'Off'}</dd>
        </div>
      ))}
    </dl>
  );
}

function SyntheticPreview({ policy }: { policy: Policy }) {
  const threshold = policy.travelMiles;
  const returnBoundary = threshold - Math.max(4, threshold * 0.2);
  const displayMiles = Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  });
  return (
    <div>
      <h3>Synthetic scenarios</h3>
      <p>These examples use hypothetical observations and no member records.</p>
      <ul>
        <li>
          New member without a saved choice uses {modes[policy.defaultMode]}.
        </li>
        <li>
          An explicit Home, Current or paid remote choice retains its saved
          setting and remains subject to eligibility.
        </li>
        <li>
          Current location becomes Last saved location after{' '}
          {policy.recentEvidenceMinutes} minutes.
        </li>
        {policy.travelDetection ? (
          <>
            <li>
              Departure qualifies when the lower estimated distance reaches{' '}
              {displayMiles.format(threshold)} miles.
            </li>
            <li>
              An open trip ends when the upper estimated distance is at most{' '}
              {displayMiles.format(returnBoundary)} miles.
            </li>
            <li>
              An uncertain departure whose distance range crosses the threshold
              keeps the existing state.
            </li>
          </>
        ) : (
          <li>
            Automatic trip prompts and inferred Dating origin changes are
            suspended.
          </li>
        )}
      </ul>
    </div>
  );
}

function RefreshFields({
  tier,
  rule,
  disabled,
  onChange,
}: {
  tier: Tier;
  rule: RefreshRule;
  disabled: boolean;
  onChange: (rule: RefreshRule) => void;
}) {
  const checks = [
    ['automatic', 'Allow refresh on cold launch'],
    ['manual', 'Allow manual refresh'],
    ['unlimited', 'Unlimited refresh'],
    ['shared', 'Share the successful-refresh allowance'],
  ] as const;
  const intervals = [
    ['automaticMinutes', 'Minimum automatic refresh interval (minutes)'],
    ['manualMinutes', 'Minimum manual refresh interval (minutes)'],
  ] as const;
  return (
    <fieldset disabled={disabled} className="onboarding-settings-grid">
      <legend>{tierLabels[tier]} refresh</legend>
      {checks.map(([key, label]) => (
        <Checkbox
          key={key}
          checked={rule[key]}
          onChange={(event) =>
            onChange({ ...rule, [key]: event.target.checked })
          }
        >
          {label}
        </Checkbox>
      ))}
      {intervals.map(([key, label]) => (
        <label key={key}>
          {label}
          <TextInput
            type="number"
            min={1}
            max={1440}
            step={1}
            value={rule[key] || ''}
            onChange={(event) =>
              onChange({ ...rule, [key]: Number(event.target.value) })
            }
          />
        </label>
      ))}
    </fieldset>
  );
}

function LocationWorkspace({
  state,
  reload,
  announce,
  notice,
  auditAvailable,
}: {
  state: LocationState;
  reload: () => void;
  announce: (message: string) => void;
  notice: string;
  auditAvailable: boolean;
}) {
  const tabsId = useId();
  const [view, setView] = useState<View>('Current policy');
  const original = state.draft?.settings ?? state.settings;
  const [settings, setSettings] = useState(original);
  const [minutes, setMinutes] = useState(
    String(original.recentEvidenceMinutes),
  );
  const [miles, setMiles] = useState(String(original.travelMiles));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState<number>();
  const [preview, setPreview] = useState<{
    policy: Policy;
    restore?: number;
  }>();
  const [conflict, setConflict] = useState(false);
  const history = useAdmin(
    'location.history',
    before === undefined ? {} : { before },
    state.revision,
  );
  const versions = items(history?.versions) as unknown as Version[];
  const oldest = versions.at(-1)?.revision;
  const numbersValid =
    /^\d{1,3}$/.test(minutes) &&
    +minutes >= 10 &&
    +minutes <= 120 &&
    /^\d{1,5}$/.test(miles) &&
    +miles >= 10 &&
    Number.isInteger(settings.acquisitionSeconds) &&
    settings.acquisitionSeconds >= 10 &&
    settings.acquisitionSeconds <= 30 &&
    Number.isInteger(settings.recoveryRetries) &&
    settings.recoveryRetries >= 0 &&
    settings.recoveryRetries <= 2 &&
    tiers.every((tier) => {
      const rule = settings.membershipRefresh[tier];
      return [rule.automaticMinutes, rule.manualMinutes].every(
        (value) => Number.isInteger(value) && value >= 1 && value <= 1440,
      );
    });
  const proposal = {
    ...settings,
    recentEvidenceMinutes: +minutes,
    travelMiles: +miles,
  };
  const changed =
    JSON.stringify(proposal) !== JSON.stringify(original) || !numbersValid;
  const base = {
    baseRevision: state.revision,
    draftVersion: state.draft?.version ?? null,
  };

  function edit() {
    setPreview(undefined);
    announce('');
  }

  async function submit(
    action: 'preview' | 'save' | 'publish' | 'rollback',
    restore?: number,
  ) {
    if (busy || conflict) return;
    setBusy(true);
    announce('');
    if (action === 'preview') setPreview(undefined);
    const input =
      action === 'preview'
        ? restore === undefined
          ? { settings: proposal }
          : { restore }
        : action === 'save'
          ? { ...base, settings: proposal }
          : {
              ...base,
              reason: reason.trim(),
              ...(restore === undefined ? {} : { restore }),
            };
    try {
      const result = await command('location.' + action, input);
      if (result.ok) {
        if (action === 'preview') {
          if (result.revision !== state.revision) {
            setConflict(true);
            announce(
              'The published policy changed. Reload it before continuing.',
            );
          } else {
            const policy = result.valid
              ? readPolicy(result.settings)
              : undefined;
            if (policy) {
              setPreview({ policy, restore });
              announce('Policy validation passed.');
            } else {
              announce(
                'Policy validation failed. Check the refresh interval and the travel threshold supported by the active location catalog.',
              );
            }
          }
        } else {
          announce(
            action === 'save'
              ? 'Location draft saved.'
              : action === 'publish'
                ? 'Location policy published.'
                : 'Location revision restored as a new revision.',
          );
          reload();
        }
      } else if (result.error === 'conflict') {
        setConflict(true);
        announce(
          'Another staff member changed the policy or draft. Reload and review the current revision.',
        );
      } else if (result.error === 'recent_mfa_required') {
        announce('Renew MFA, then retry this action.');
      } else {
        announce(
          'The signed service could not accept this action. Check your access and the policy limits.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="discovery-management">
      <WorkspaceTabs
        label="Location policy"
        tabsId={tabsId}
        views={views}
        tab={view}
        onSelect={setView}
      />
      <div aria-live="polite">
        {notice && <p>{notice}</p>}
        {conflict && (
          <Button variant="secondary" onClick={reload}>
            Reload location policy
          </Button>
        )}
      </div>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="Current policy"
        active={view === 'Current policy'}
      >
        <section className="admin-surface">
          <h2>Published revision {state.revision}</h2>
          <PolicySummary policy={state.settings} />
        </section>
        <section className="admin-surface">
          <h2>Protected safeguards</h2>
          <ul>
            <li>Background and closed-app tracking are off.</li>
            <li>
              The recent evidence window governs Home confirmation and recent
              distance disclosure. Evidence can remain usable for up to 24
              hours. Fine evidence also requires the originating session and
              permission.
            </li>
            <li>
              The server owns the 90-second proof window, scoped precision
              checks, account and session budgets, and active-market checks.
            </li>
            <li>
              Failed attempts never consume a membership allowance. Initial
              setup and expired evidence can recover under the protected abuse
              limits. No routine location checks run while the app remains open.
            </li>
            <li>
              Home changes require member confirmation and qualifying evidence.
              A remote Dating choice cannot replace device evidence.
            </li>
            <li>
              Other members receive only authorized area labels and approximate
              distance bands. Exact coordinates and trip state stay private.
            </li>
          </ul>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="Draft and preview"
        active={view === 'Draft and preview'}
      >
        <section className="admin-surface">
          <h2>
            {state.draft
              ? 'Saved draft ' + state.draft.version
              : 'Policy draft'}
          </h2>
          <p>
            Changes to the default affect members who have no saved choice.
            Explicit choices remain stored.
          </p>
          <fieldset
            disabled={busy || conflict || !state.canEdit}
            className="onboarding-settings-grid"
          >
            <legend>Editable policy</legend>
            <label>
              Recent evidence window (minutes)
              <TextInput
                type="number"
                min={10}
                max={120}
                step={1}
                value={minutes}
                onChange={(event) => {
                  setMinutes(event.target.value);
                  edit();
                }}
              />
            </label>
            <label>
              Significant travel threshold (miles)
              <TextInput
                type="number"
                min={10}
                step={1}
                value={miles}
                onChange={(event) => {
                  setMiles(event.target.value);
                  edit();
                }}
              />
            </label>
            <label>
              Default Dating mode
              <Select
                value={settings.defaultMode}
                onChange={(event) => {
                  const selected = event.target.value;
                  if (mode(selected)) {
                    setSettings({ ...settings, defaultMode: selected });
                    edit();
                  }
                }}
              >
                {Object.entries(modes).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Acquisition timeout (seconds)
              <TextInput
                type="number"
                min={10}
                max={30}
                step={1}
                value={settings.acquisitionSeconds || ''}
                onChange={(event) => {
                  setSettings({
                    ...settings,
                    acquisitionSeconds: Number(event.target.value),
                  });
                  edit();
                }}
              />
            </label>
            <label>
              Recovery retries per request
              <TextInput
                type="number"
                min={0}
                max={2}
                step={1}
                value={settings.recoveryRetries}
                onChange={(event) => {
                  setSettings({
                    ...settings,
                    recoveryRetries: Number(event.target.value),
                  });
                  edit();
                }}
              />
            </label>
            {switches.map(([key, label]) => (
              <Checkbox
                key={key}
                checked={settings[key]}
                onChange={(event) => {
                  setSettings({ ...settings, [key]: event.target.checked });
                  edit();
                }}
              >
                {label}
              </Checkbox>
            ))}
          </fieldset>
          {tiers.map((tier) => (
            <RefreshFields
              key={tier}
              tier={tier}
              rule={settings.membershipRefresh[tier]}
              disabled={busy || conflict || !state.canEdit}
              onChange={(rule) => {
                setSettings({
                  ...settings,
                  membershipRefresh: {
                    ...settings.membershipRefresh,
                    [tier]: rule,
                  },
                });
                edit();
              }}
            />
          ))}
          <p>
            The catalog determines the maximum travel threshold. A revision
            cannot set an unreachable threshold.
          </p>
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={busy || conflict || !numbersValid}
              onClick={() => void submit('preview')}
            >
              Validate and preview
            </Button>
            {state.canEdit && (
              <Button
                disabled={busy || conflict || !numbersValid || !changed}
                onClick={() => void submit('save')}
              >
                Save location draft
              </Button>
            )}
          </div>
          {preview?.restore === undefined && preview && (
            <SyntheticPreview policy={preview.policy} />
          )}
          {state.canPublish && (
            <>
              <label>
                Publication reason
                <TextInput
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <Button
                disabled={
                  busy || conflict || changed || !state.draft || !reason.trim()
                }
                onClick={() => void submit('publish')}
              >
                Publish location draft
              </Button>
            </>
          )}
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="History"
        active={view === 'History'}
      >
        <section className="admin-surface">
          <h2>Location policy history</h2>
          {auditAvailable && (
            <p>
              <Link href="/audit-logs">View signed audit history</Link>
            </p>
          )}
          <Status result={history}>
            <ol className="onboarding-history">
              {versions.map((version) => (
                <li key={version.revision}>
                  <div>
                    <strong>
                      Revision {version.revision}
                      {version.revision === state.revision ? ' · Current' : ''}
                    </strong>
                    <p>
                      {version.action === 'rollback'
                        ? 'Restored revision ' + version.source_revision
                        : version.action === 'initial'
                          ? 'Initial policy'
                          : 'Published policy'}{' '}
                      · {when(version.recorded_at)}
                    </p>
                  </div>
                  {state.canPublish && version.revision !== state.revision && (
                    <Button
                      variant="secondary"
                      disabled={busy || conflict}
                      onClick={() => void submit('preview', version.revision)}
                    >
                      Preview rollback to revision {version.revision}
                    </Button>
                  )}
                </li>
              ))}
            </ol>
            <div className="admin-actions">
              {before !== undefined && (
                <Button
                  variant="secondary"
                  onClick={() => setBefore(undefined)}
                >
                  Latest revisions
                </Button>
              )}
              {versions.length === 50 && oldest !== undefined && (
                <Button variant="secondary" onClick={() => setBefore(oldest)}>
                  Older revisions
                </Button>
              )}
            </div>
          </Status>
          {preview?.restore !== undefined && state.canPublish && (
            <div>
              <h3>Restore revision {preview.restore}</h3>
              {state.draft && (
                <p>Restoring a revision clears the saved policy draft.</p>
              )}
              <PolicySummary policy={preview.policy} />
              <SyntheticPreview policy={preview.policy} />
              <label>
                Rollback reason
                <TextInput
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <Button
                disabled={busy || conflict || !reason.trim()}
                onClick={() => void submit('rollback', preview.restore)}
              >
                Restore location policy
              </Button>
            </div>
          )}
        </section>
      </WorkspaceTabPanel>
    </div>
  );
}

export function LocationAdministration({
  auditAvailable,
}: {
  auditAvailable: boolean;
}) {
  const [generation, setGeneration] = useState(0);
  const [notice, setNotice] = useState('');
  const result = useAdmin('location.state', {}, generation);
  const settings = result?.ok ? readPolicy(result.settings) : undefined;
  return (
    <Status result={result}>
      {result?.ok && settings && (
        <LocationWorkspace
          key={generation}
          state={{ ...(result as unknown as LocationState), settings }}
          reload={() => setGeneration((value) => value + 1)}
          announce={setNotice}
          notice={notice}
          auditAvailable={auditAvailable}
        />
      )}
    </Status>
  );
}
