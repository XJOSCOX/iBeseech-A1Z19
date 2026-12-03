'use client';

import Link from 'next/link';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { Button, Checkbox, Select, TextInput } from '@/components/ui/controls';
import {
  WorkspaceTabPanel,
  WorkspaceTabs,
} from '@/components/ui/workspace-tabs';
import {
  command,
  items,
  obj,
  Status,
  str,
  useAdmin,
  when,
  words,
} from './shared';

type Tier = 'free' | 'gold' | 'platinum';
type Filter = {
  filterId: string;
  enabled: boolean;
  allowedTiers: Tier[];
  valueType: string;
  allowedValues: string[];
  selectionLimit: number;
};
type Settings = {
  revision: number;
  status: string;
  algorithmVersion: number;
  ranking: { weights: Record<string, number> };
  distance: { bandsMiles: number[]; disclosureEpochHours: number };
  filters: Filter[];
  savedFilters: Record<Tier, number>;
  highlights: { templateId: string; visibleFieldIds: string[] }[];
  profile: { allowedFieldOrder: string[] };
  paging: { defaultSize: number; maxSize: number };
  fairExposure: { windowHours: number; perCandidateCap: number };
  queryBudget: Record<string, number>;
  location: { maxSelected: Record<Tier, number> };
  presence?: {
    heartbeatSeconds: number;
    onlineTimeoutSeconds: number;
    recentlyActiveSeconds: number;
  };
};
type Draft = {
  id: string;
  generation: number;
  base_revision: number;
  settings: Settings;
};
type State = {
  revision: number;
  published: Settings;
  supported: Settings;
  draft: Draft | null;
  canEdit: boolean;
  canPublish: boolean;
  canAttest: boolean;
};
type View = 'Ranking' | 'Filters' | 'Presentation' | 'Operations' | 'History';
const views: readonly View[] = [
  'Ranking',
  'Filters',
  'Presentation',
  'Operations',
  'History',
];
const tiers: readonly Tier[] = ['free', 'gold', 'platinum'];
const clone = (settings: Settings): Settings => structuredClone(settings);
const presenceFields = [
  ['heartbeatSeconds', 'Foreground heartbeat (seconds)', 15, 120],
  ['onlineTimeoutSeconds', 'Online timeout (seconds)', 45, 300],
  ['recentlyActiveSeconds', 'Recently active window (seconds)', 300, 3600],
] as const;
const number = (value: string, fallback: number) =>
  /^\d{1,4}$/.test(value) ? Number(value) : fallback;

function validDraft(value: unknown): Draft | null {
  const draft = obj(value);
  const settings = obj(draft.settings);
  return typeof draft.id === 'string' &&
    typeof draft.generation === 'number' &&
    typeof draft.base_revision === 'number' &&
    Array.isArray(settings.filters)
    ? (draft as unknown as Draft)
    : null;
}

function Workspace({ state, reload }: { state: State; reload: () => void }) {
  const saved = validDraft(state.draft);
  const [settings, setSettings] = useState<Settings>(
    clone({ ...state.published, ...saved?.settings }),
  );
  const [view, setView] = useState<View>('Ranking');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const history = useAdmin('discovery.history', {}, state.revision);
  const change = (apply: (draft: Settings) => void) => {
    setSettings((current) => {
      const next = clone(current);
      apply(next);
      return next;
    });
    setPreview([]);
  };
  const submit = async (operation: string, input: Record<string, unknown>) => {
    setBusy(true);
    try {
      const response = await command('discovery.' + operation, input);
      setPreview(words(response.errors));
      if (response.ok) {
        setMessage(
          operation === 'preview'
            ? 'Preview passed.'
            : operation === 'save'
              ? 'Draft saved.'
              : operation === 'publish'
                ? 'Configuration published.'
                : operation === 'rollback'
                  ? 'Previous settings restored as a new revision.'
                  : 'Development evidence recorded.',
        );
        if (operation !== 'preview') reload();
      } else {
        setMessage(
          response.error === 'recent_mfa_required'
            ? 'Renew MFA before this action.'
            : response.error === 'conflict'
              ? 'The configuration changed. Reload and review it.'
              : 'The action was not accepted.',
        );
      }
    } finally {
      setBusy(false);
    }
  };
  const revision = state.revision;
  const save = () =>
    submit('save', {
      revision,
      draftId: saved?.id ?? null,
      generation: saved?.generation ?? null,
      settings,
    });
  const publish = () =>
    submit('publish', {
      revision,
      draftId: saved?.id ?? null,
      generation: saved?.generation ?? null,
      reason: reason.trim(),
    });
  return (
    <div className="discovery-management">
      <section className="admin-surface">
        <div className="admin-card-heading">
          <div>
            <h2>Published revision {revision}</h2>
            <p>
              Changes become available to the installed Android app after
              publication.
            </p>
            <p>
              {saved
                ? `Saved draft (generation ${saved.generation})`
                : 'No saved draft'}
            </p>
          </div>
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void submit('preview', { settings })}
            >
              Validate preview
            </Button>
            {state.canEdit && (
              <Button disabled={busy} onClick={() => void save()}>
                Save draft
              </Button>
            )}
          </div>
        </div>
        {message && <p role="status">{message}</p>}
        {preview.length > 0 && <p role="alert">Review: {preview.join(', ')}</p>}
      </section>
      <WorkspaceTabs
        label="Discovery settings"
        tabsId="discovery-management"
        views={views}
        tab={view}
        onSelect={setView}
      />
      <WorkspaceTabPanel
        tabsId="discovery-management"
        view="Ranking"
        active={view === 'Ranking'}
      >
        <section className="admin-surface">
          <h2>Ranking weights</h2>
          <p>
            Weights must total 100. Eligibility and privacy checks always run
            first.
          </p>
          <div className="discovery-control-grid">
            {Object.entries(settings.ranking.weights).map(([key, value]) => (
              <label key={key}>
                {key}
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={value}
                  disabled={!state.canEdit}
                  onChange={(event) =>
                    change((draft) => {
                      draft.ranking.weights[key] = number(
                        event.target.value,
                        value,
                      );
                    })
                  }
                />
              </label>
            ))}
          </div>
          <p>
            Total:{' '}
            {Object.values(settings.ranking.weights).reduce(
              (sum, value) => sum + value,
              0,
            )}
            %
          </p>
          <h3>Fair exposure</h3>
          <div className="discovery-control-grid">
            {(['windowHours', 'perCandidateCap'] as const).map((key) => (
              <label key={key}>
                {key === 'windowHours'
                  ? 'Exposure window (hours)'
                  : 'Per candidate cap'}
                <TextInput
                  type="number"
                  min={1}
                  value={settings.fairExposure[key]}
                  disabled={!state.canEdit}
                  onChange={(event) =>
                    change((draft) => {
                      draft.fairExposure[key] = number(
                        event.target.value,
                        draft.fairExposure[key],
                      );
                    })
                  }
                />
              </label>
            ))}
          </div>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId="discovery-management"
        view="Filters"
        active={view === 'Filters'}
      >
        <section className="admin-surface">
          <h2>Available search filters</h2>
          <p>
            Only configured choices are accepted by the protected search query.
          </p>
          <div className="discovery-filter-list">
            {settings.filters.map((filter, index) => {
              const supported = state.supported.filters.find(
                (item) => item.filterId === filter.filterId,
              );
              return (
                <div className="discovery-filter-row" key={filter.filterId}>
                  <div>
                    <strong>{filter.filterId}</strong>
                    <small>{filter.valueType}</small>
                  </div>
                  <Checkbox
                    checked={filter.enabled}
                    disabled={
                      !state.canEdit ||
                      (!supported?.allowedValues.length &&
                        ![
                          'age',
                          'distance',
                          'minimumPhotos',
                          'height',
                          'recentlyActive',
                          'identityVerified',
                          'hasBiography',
                        ].includes(filter.filterId))
                    }
                    onChange={(event) =>
                      change((draft) => {
                        const selected = draft.filters[index];
                        if (selected) selected.enabled = event.target.checked;
                      })
                    }
                  >
                    Available
                  </Checkbox>
                  <div className="discovery-tier-list">
                    {tiers.map((tier) => (
                      <Checkbox
                        key={tier}
                        checked={filter.allowedTiers.includes(tier)}
                        disabled={
                          !state.canEdit ||
                          !supported?.allowedTiers.includes(tier)
                        }
                        onChange={(event) =>
                          change((draft) => {
                            const target = draft.filters[index];
                            if (!target) return;
                            const selected = new Set(target.allowedTiers);
                            if (event.target.checked) selected.add(tier);
                            else selected.delete(tier);
                            target.allowedTiers = tiers.filter((item) =>
                              selected.has(item),
                            );
                          })
                        }
                      >
                        {tier}
                      </Checkbox>
                    ))}
                  </div>
                  <label className="discovery-filter-limit">
                    Selection limit
                    <TextInput
                      type="number"
                      min={1}
                      max={20}
                      value={filter.selectionLimit}
                      disabled={!state.canEdit}
                      onChange={(event) =>
                        change((draft) => {
                          const target = draft.filters[index];
                          if (target) {
                            target.selectionLimit = number(
                              event.target.value,
                              target.selectionLimit,
                            );
                          }
                        })
                      }
                    />
                  </label>
                  {supported && supported.allowedValues.length > 0 && (
                    <details>
                      <summary>Choices ({filter.allowedValues.length})</summary>
                      <div className="discovery-choice-list">
                        {supported.allowedValues.map((choice) => (
                          <Checkbox
                            key={choice}
                            checked={filter.allowedValues.includes(choice)}
                            disabled={!state.canEdit}
                            onChange={(event) =>
                              change((draft) => {
                                const target = draft.filters[index];
                                if (!target) return;
                                const selected = new Set(target.allowedValues);
                                if (event.target.checked) selected.add(choice);
                                else selected.delete(choice);
                                target.allowedValues =
                                  supported.allowedValues.filter((item) =>
                                    selected.has(item),
                                  );
                              })
                            }
                          >
                            {choice.replaceAll('_', ' ')}
                          </Checkbox>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId="discovery-management"
        view="Presentation"
        active={view === 'Presentation'}
      >
        <section className="admin-surface">
          <h2>Distance disclosure</h2>
          <p>
            Members see only approximate bands. Exact location evidence remains
            private.
          </p>
          <div className="discovery-choice-list">
            {state.supported.distance.bandsMiles.map((band) => (
              <Checkbox
                key={band}
                checked={settings.distance.bandsMiles.includes(band)}
                disabled={!state.canEdit}
                onChange={(event) =>
                  change((draft) => {
                    draft.distance.bandsMiles = event.target.checked
                      ? [...draft.distance.bandsMiles, band].sort(
                          (a, b) => a - b,
                        )
                      : draft.distance.bandsMiles.filter(
                          (item) => item !== band,
                        );
                  })
                }
              >
                Within {band} miles
              </Checkbox>
            ))}
          </div>
          <label>
            Disclosure stability (hours)
            <TextInput
              type="number"
              min={24}
              max={168}
              value={settings.distance.disclosureEpochHours}
              disabled={!state.canEdit}
              onChange={(event) =>
                change((draft) => {
                  draft.distance.disclosureEpochHours = number(
                    event.target.value,
                    draft.distance.disclosureEpochHours,
                  );
                })
              }
            />
          </label>
          <h3>Common ground</h3>
          <div className="discovery-choice-list">
            {state.supported.highlights.map((template) => (
              <Checkbox
                key={template.templateId}
                checked={settings.highlights.some(
                  (item) => item.templateId === template.templateId,
                )}
                disabled={!state.canEdit}
                onChange={(event) =>
                  change((draft) => {
                    draft.highlights = event.target.checked
                      ? [...draft.highlights, template]
                      : draft.highlights.filter(
                          (item) => item.templateId !== template.templateId,
                        );
                  })
                }
              >
                {template.templateId}
              </Checkbox>
            ))}
          </div>
          <h3>Profile field order</h3>
          <ol className="discovery-order">
            {settings.profile.allowedFieldOrder.map((field, index) => (
              <li key={field}>
                <span>{field}</span>
                <div>
                  <Button
                    variant="secondary"
                    aria-label={`Move ${field} up`}
                    disabled={!state.canEdit || index === 0}
                    onClick={() =>
                      change((draft) => {
                        const order = draft.profile.allowedFieldOrder;
                        const before = order[index - 1];
                        const current = order[index];
                        if (!before || !current) return;
                        order[index - 1] = current;
                        order[index] = before;
                      })
                    }
                  >
                    <ArrowUp size={16} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={`Move ${field} down`}
                    disabled={
                      !state.canEdit ||
                      index === settings.profile.allowedFieldOrder.length - 1
                    }
                    onClick={() =>
                      change((draft) => {
                        const order = draft.profile.allowedFieldOrder;
                        const after = order[index + 1];
                        const current = order[index];
                        if (!after || !current) return;
                        order[index + 1] = current;
                        order[index] = after;
                      })
                    }
                  >
                    <ArrowDown size={16} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId="discovery-management"
        view="Operations"
        active={view === 'Operations'}
      >
        {settings.presence && (
          <section className="admin-surface">
            <h2>Activity and presence</h2>
            <p>
              The online timeout must allow at least two heartbeats. The
              recently active window must be longer than the online timeout.
            </p>
            <div className="discovery-control-grid">
              {presenceFields.map(([key, label, min, max]) => (
                <label key={key}>
                  {label}
                  <TextInput
                    type="number"
                    min={min}
                    max={max}
                    value={settings.presence?.[key]}
                    disabled={!state.canEdit}
                    onChange={(event) =>
                      change((draft) => {
                        if (draft.presence) {
                          draft.presence[key] = number(
                            event.target.value,
                            draft.presence[key],
                          );
                        }
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </section>
        )}
        <section className="admin-surface">
          <h2>Page and location limits</h2>
          <Checkbox
            checked={settings.status === 'enabled'}
            disabled={!state.canEdit}
            onChange={(event) =>
              change((draft) => {
                draft.status = event.target.checked ? 'enabled' : 'disabled';
              })
            }
          >
            Discovery available
          </Checkbox>
          <div className="discovery-control-grid">
            {(['defaultSize', 'maxSize'] as const).map((key) => (
              <label key={key}>
                {key === 'defaultSize'
                  ? 'Default page size'
                  : 'Maximum page size'}
                <TextInput
                  type="number"
                  min={1}
                  max={20}
                  value={settings.paging[key]}
                  disabled={!state.canEdit}
                  onChange={(event) =>
                    change((draft) => {
                      draft.paging[key] = number(
                        event.target.value,
                        draft.paging[key],
                      );
                    })
                  }
                />
              </label>
            ))}
            <label>
              Platinum selected locations
              <TextInput
                type="number"
                min={2}
                max={10}
                value={settings.location.maxSelected.platinum}
                disabled={!state.canEdit}
                onChange={(event) =>
                  change((draft) => {
                    draft.location.maxSelected.platinum = number(
                      event.target.value,
                      draft.location.maxSelected.platinum,
                    );
                  })
                }
              />
            </label>
            {(['gold', 'platinum'] as const).map((tier) => (
              <label key={tier}>
                {tier} saved filters
                <TextInput
                  type="number"
                  min={0}
                  max={10}
                  value={settings.savedFilters[tier]}
                  disabled={!state.canEdit}
                  onChange={(event) =>
                    change((draft) => {
                      draft.savedFilters[tier] = number(
                        event.target.value,
                        draft.savedFilters[tier],
                      );
                    })
                  }
                />
              </label>
            ))}
            {(
              [
                ['windowSeconds', 'Request window (seconds)'],
                ['maxRequests', 'Requests per window'],
                ['maxLocationChanges', 'Location changes per window'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <TextInput
                  type="number"
                  min={1}
                  value={settings.queryBudget[key]}
                  disabled={!state.canEdit}
                  onChange={(event) =>
                    change((draft) => {
                      draft.queryBudget[key] = number(
                        event.target.value,
                        draft.queryBudget[key] ?? 1,
                      );
                    })
                  }
                />
              </label>
            ))}
          </div>
          {state.canPublish && (
            <div className="admin-actions">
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
                  busy ||
                  !saved ||
                  !reason.trim() ||
                  JSON.stringify(settings) !== JSON.stringify(saved.settings)
                }
                onClick={() => void publish()}
              >
                Publish saved draft
              </Button>
            </div>
          )}
        </section>
        {state.canAttest && (
          <DevelopmentEvidence
            disabled={busy}
            submit={submit}
            revision={revision}
          />
        )}
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId="discovery-management"
        view="History"
        active={view === 'History'}
      >
        <section className="admin-surface">
          <h2>Published history</h2>
          <Status result={history}>
            <div className="admin-table">
              <table>
                <thead>
                  <tr>
                    <th>Revision</th>
                    <th>Published</th>
                    <th>Reason</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items(history?.versions).map((version) => (
                    <tr key={String(version.revision)}>
                      <td>{String(version.revision)}</td>
                      <td>{when(version.published_at)}</td>
                      <td>{str(version.reason)}</td>
                      <td>
                        {state.canPublish && version.revision !== revision && (
                          <Button
                            variant="secondary"
                            disabled={busy || !reason.trim()}
                            onClick={() =>
                              void submit('rollback', {
                                revision,
                                restore: version.revision,
                                reason: reason.trim(),
                              })
                            }
                          >
                            Restore as new revision
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {state.canPublish && (
              <label>
                Rollback reason{' '}
                <TextInput
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}
          </Status>
        </section>
      </WorkspaceTabPanel>
    </div>
  );
}

function DevelopmentEvidence({
  disabled,
  submit,
  revision,
}: {
  disabled: boolean;
  submit: (operation: string, input: Record<string, unknown>) => Promise<void>;
  revision: number;
}) {
  const [accountId, setAccountId] = useState('');
  const [kind, setKind] = useState('photo');
  const [expiresAt, setExpiresAt] = useState('');
  const evidence = useAdmin('discovery.evidence', {}, revision);
  return (
    <section className="admin-surface">
      <h2>Development evidence</h2>
      <p>
        Time-bound, environment-scoped test evidence. It never creates a public
        verification badge.
      </p>
      <div className="discovery-control-grid">
        <label>
          Member account ID
          <TextInput
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        </label>
        <label>
          Evidence
          <Select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="photo">Photo verification test evidence</option>
            <option value="gold">Gold entitlement test evidence</option>
            <option value="platinum">Platinum entitlement test evidence</option>
          </Select>
        </label>
        <label>
          Expires at
          <TextInput
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
          />
        </label>
      </div>
      <Button
        disabled={disabled || !accountId || !expiresAt}
        onClick={() =>
          void submit(
            kind === 'gold' || kind === 'platinum' ? 'entitle' : 'attest',
            {
              accountId,
              expiresAt: new Date(expiresAt).toISOString(),
              ...(kind === 'gold' || kind === 'platinum'
                ? { tier: kind }
                : { level: kind }),
            },
          )
        }
      >
        Record evidence
      </Button>
      <h3>Active Development evidence</h3>
      <Status result={evidence}>
        <div className="admin-table">
          <table>
            <thead>
              <tr>
                <th>Account ID</th>
                <th>Evidence</th>
                <th>Expires</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {items(evidence?.rows).map((entry) => (
                <tr key={str(entry.id)}>
                  <td className="admin-reference">{str(entry.accountId)}</td>
                  <td>{str(entry.value)}</td>
                  <td>{when(entry.expiresAt)}</td>
                  <td>
                    <Button
                      variant="secondary"
                      disabled={disabled}
                      onClick={() =>
                        void submit('revokeEvidence', {
                          evidenceId: entry.id,
                          kind: entry.kind,
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Status>
    </section>
  );
}

export function DiscoveryAdministration({
  locationAvailable,
}: {
  locationAvailable: boolean;
}) {
  const [generation, setGeneration] = useState(0);
  const result = useAdmin('discovery.state', {}, generation);
  const state = result as unknown as State | undefined;
  return (
    <Status result={result}>
      {locationAvailable && state?.published && (
        <p>
          Discovery manages search, radius and selected-location limits. Use{' '}
          <Link href="/location">Location Management</Link> for device refresh,
          travel and Dating mode.
        </p>
      )}
      {state?.published && (
        <Workspace
          key={generation}
          state={state}
          reload={() => setGeneration((current) => current + 1)}
        />
      )}
    </Status>
  );
}
