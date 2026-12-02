'use client';

import { useId, useState, type FormEvent } from 'react';
import { Button, Select, TextInput } from '@/components/ui/controls';
import { Status as Badge } from '@/components/ui/surfaces';
import {
  WorkspaceTabs,
  WorkspaceTabPanel,
} from '@/components/ui/workspace-tabs';
import {
  command,
  Confirm,
  items,
  obj,
  pageSize,
  RecordStatus,
  Status,
  str,
  Table,
  useAdmin,
  when,
  type Row,
} from './shared';

const number = (value: unknown) =>
  typeof value === 'number' ? value.toLocaleString() : '—';

function Capacity({ data }: { data: Row }) {
  return (
    <dl className="admin-metrics registration-capacity-metrics">
      <div>
        <dt>Effective capacity</dt>
        <dd>{number(data.effectiveMaximum)}</dd>
      </div>
      <div>
        <dt>Admitted members</dt>
        <dd>{number(data.admitted)}</dd>
      </div>
      <div>
        <dt>Pending reservations</dt>
        <dd>{number(data.reserved)}</dd>
      </div>
      <div>
        <dt>Available slots</dt>
        <dd>{number(data.slots)}</dd>
      </div>
      <div>
        <dt>Utilization</dt>
        <dd>
          {typeof data.utilization === 'number'
            ? number(data.utilization) + '%'
            : '—'}
        </dd>
      </div>
      <div>
        <dt>Capacity state</dt>
        <dd>
          {data.overCapacity
            ? 'Over capacity'
            : data.full
              ? 'Full'
              : typeof data.effectiveMaximum === 'number'
                ? 'Available'
                : 'Unavailable'}
        </dd>
      </div>
    </dl>
  );
}

function ProposedChange({
  maximum,
  policy,
  onSaved,
}: {
  maximum: number;
  policy: Row;
  onSaved: () => void;
}) {
  const revision = str(policy.revision);
  const [preview, setPreview] = useState<{ data: Row; input: Row }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const input = {
      maximum: Number(data.get('maximum')),
      enabled: data.get('enabled') === 'true',
    };
    setPreview(undefined);
    setError(false);
    setBusy(true);
    try {
      const result = await command('registration.preview', input);
      if (result.ok && result.revision === revision)
        setPreview({ data: result, input });
      else setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form
        className="registration-proposal-form"
        onSubmit={review}
        onChange={() => {
          setPreview(undefined);
          setError(false);
        }}
        aria-busy={busy}
      >
        <label className="settings-row">
          <span>
            Proposed operational capacity
            <small>Up to {number(maximum)} members in this environment.</small>
          </span>
          <TextInput
            aria-label="Proposed operational capacity"
            name="maximum"
            type="number"
            min={0}
            max={maximum}
            step={1}
            defaultValue={
              typeof policy.operationalMaximum === 'number'
                ? policy.operationalMaximum
                : undefined
            }
            disabled={busy}
            required
          />
        </label>
        <label className="settings-row">
          <span>
            Proposed registration state
            <small>
              Applies to new registrations after approval and publication.
            </small>
          </span>
          <Select
            aria-label="Proposed registration state"
            name="enabled"
            defaultValue={String(policy.enabled === true)}
            disabled={busy}
          >
            <option value="false">Disabled</option>
            <option value="true">Enabled</option>
          </Select>
        </label>
        <div className="admin-actions settings-form-actions">
          <Button type="submit" disabled={busy}>
            {busy ? 'Reviewing…' : 'Review change'}
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert">
          Unable to review this change. Reload the current policy and try again.
        </p>
      )}
      {preview && (
        <div className="registration-impact">
          <h3>Projected impact</h3>
          <Capacity data={preview.data} />
          <Confirm
            title="Submit for independent approval"
            onSubmit={() =>
              command('registration.propose', { ...preview.input, revision })
            }
            onDone={() => {
              setPreview(undefined);
              onSaved();
            }}
          >
            <p>
              Propose {number(preview.input.maximum)} slots with registration{' '}
              {preview.input.enabled ? 'enabled' : 'disabled'}.
            </p>
          </Confirm>
        </div>
      )}
    </>
  );
}

const registrationViews = [
  'Current policy',
  'Proposals',
  'Policy history',
] as const;

export function RegistrationAdministration({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const tabsId = useId();
  const [revision, setRevision] = useState(0);
  const [tab, setTab] =
    useState<(typeof registrationViews)[number]>('Current policy');
  const status = useAdmin('registration.status', {}, revision);
  const policy = obj(status?.policy);
  const reload = () => setRevision((current) => current + 1);

  return (
    <>
      <div className="settings-workspace">
        <header className="overview-intro">
          <h1 id="section-title">{title}</h1>
          <p>{description}</p>
        </header>
        <WorkspaceTabs
          label="Registration sections"
          tabsId={tabsId}
          views={registrationViews}
          tab={tab}
          onSelect={setTab}
        />
      </div>
      <Status result={status}>
        <WorkspaceTabPanel
          tabsId={tabsId}
          view="Current policy"
          active={tab === 'Current policy'}
        >
          <section
            className="admin-surface admin-directory"
            aria-labelledby="registration-capacity"
          >
            <div className="admin-card-heading">
              <h2 id="registration-capacity" className="admin-card-title">
                Member capacity
              </h2>
              <Badge tone={status?.effectiveOpen ? 'success' : 'neutral'}>
                {status?.effectiveOpen
                  ? 'Policy gates open'
                  : 'Policy gates closed'}
              </Badge>
            </div>
            <Capacity data={status ?? {}} />
          </section>
          <section
            className="admin-surface admin-directory"
            aria-labelledby="registration-policy"
          >
            <div className="admin-card-heading">
              <h2 id="registration-policy" className="admin-card-title">
                Registration policy
              </h2>
            </div>
            <dl className="registration-policy-details">
              <div>
                <dt>Environment ceiling</dt>
                <dd>{number(status?.environmentMaximum)}</dd>
              </div>
              <div>
                <dt>Operational capacity</dt>
                <dd>{number(policy.operationalMaximum)}</dd>
              </div>
              <div>
                <dt>Policy state</dt>
                <dd>
                  {typeof policy.enabled !== 'boolean'
                    ? 'Unavailable'
                    : policy.enabled
                      ? 'Enabled'
                      : 'Disabled'}
                </dd>
              </div>
              <div>
                <dt>Policy revision</dt>
                <dd>{str(policy.revision) || '—'}</dd>
              </div>
              <div>
                <dt>Last authorized change</dt>
                <dd>{when(policy.lastChangeAt)}</dd>
              </div>
              {policy.lastChangedBy != null && (
                <div>
                  <dt>Changed by</dt>
                  <dd>{str(policy.lastChangedBy)}</dd>
                </div>
              )}
            </dl>
          </section>
        </WorkspaceTabPanel>
        <WorkspaceTabPanel
          tabsId={tabsId}
          view="Proposals"
          active={tab === 'Proposals'}
        >
          {status?.canManage === true &&
            typeof status.environmentMaximum === 'number' && (
              <section
                className="admin-surface admin-directory"
                aria-labelledby="registration-proposal"
              >
                <div className="admin-card-heading">
                  <div>
                    <h2 id="registration-proposal" className="admin-card-title">
                      Propose a change
                    </h2>
                    <p className="settings-help">
                      Preview the impact before submitting for independent
                      approval.
                    </p>
                  </div>
                </div>
                <ProposedChange
                  key={str(policy.revision)}
                  maximum={status.environmentMaximum}
                  policy={policy}
                  onSaved={reload}
                />
              </section>
            )}
          {tab === 'Proposals' && (
            <PolicyRecords
              view="proposals"
              revision={revision}
              reload={reload}
            />
          )}
        </WorkspaceTabPanel>
        <WorkspaceTabPanel
          tabsId={tabsId}
          view="Policy history"
          active={tab === 'Policy history'}
        >
          {tab === 'Policy history' && (
            <PolicyRecords view="history" revision={revision} reload={reload} />
          )}
        </WorkspaceTabPanel>
      </Status>
    </>
  );
}

function PolicyRecords({
  view,
  revision,
  reload,
}: {
  view: 'proposals' | 'history';
  revision: number;
  reload: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const records = useAdmin('registration.' + view, { offset }, revision);
  const rows = items(records?.rows);
  return (
    <section className="admin-surface admin-directory">
      <div className="admin-card-heading">
        <h2 className="admin-card-title">
          {view === 'proposals' ? 'Policy proposals' : 'Published changes'}
        </h2>
      </div>
      <Status result={records}>
        {view === 'proposals' ? (
          <Table
            responsive
            data={rows.slice(0, pageSize)}
            empty="No policy proposals."
            columns={[
              { label: 'Proposed', cell: (row) => when(row.createdAt) },
              {
                label: 'Capacity',
                cell: (row) => number(row.effectiveMaximum),
              },
              {
                label: 'Registration',
                cell: (row) => (row.enabled ? 'Enabled' : 'Disabled'),
              },
              { label: 'Projected slots', cell: (row) => number(row.slots) },
              {
                label: 'Status',
                cell: (row) => <RecordStatus value={row.status} />,
              },
              {
                label: 'Action',
                cell: (row) =>
                  row.status === 'Pending review' && row.canApprove ? (
                    <Confirm
                      title="Approve policy change"
                      onSubmit={() =>
                        command('registration.approve', { id: row.id })
                      }
                      onDone={reload}
                    >
                      <p>
                        Review capacity and registration state before approving
                        this proposal.
                      </p>
                    </Confirm>
                  ) : row.status === 'Approved' && row.canPublish ? (
                    <Confirm
                      title="Publish policy change"
                      onSubmit={() =>
                        command('registration.publish', { id: row.id })
                      }
                      onDone={reload}
                    >
                      <p>
                        Apply this independently approved proposal to new
                        registrations.
                      </p>
                    </Confirm>
                  ) : (
                    '—'
                  ),
              },
            ]}
          />
        ) : (
          <Table
            responsive
            data={rows.slice(0, pageSize)}
            empty="No published policy changes."
            columns={[
              { label: 'Published', cell: (row) => when(row.at) },
              { label: 'Actor', cell: (row) => str(row.actor) },
              {
                label: 'Capacity',
                cell: (row) =>
                  number(obj(row.before).operationalMaximum) +
                  ' → ' +
                  number(obj(row.after).operationalMaximum),
              },
              {
                label: 'Registration',
                cell: (row) =>
                  obj(row.after).enabled ? 'Enabled' : 'Disabled',
              },
              {
                label: 'Revision',
                cell: (row) => str(obj(row.after).revision),
              },
            ]}
          />
        )}
        {(offset > 0 || rows.length > pageSize) && (
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={offset === 0}
              onClick={() => setOffset(offset - pageSize)}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              disabled={rows.length <= pageSize}
              onClick={() => setOffset(offset + pageSize)}
            >
              Next
            </Button>
          </div>
        )}
      </Status>
    </section>
  );
}
