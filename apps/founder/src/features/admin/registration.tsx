'use client';

import { useState, type FormEvent } from 'react';
import { Button, Select, TextInput } from '@/components/ui/controls';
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
    <dl className="admin-metrics">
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
  revision,
  onSaved,
}: {
  maximum: number;
  revision: string;
  onSaved: () => void;
}) {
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
        className="admin-tools"
        onSubmit={review}
        onChange={() => setPreview(undefined)}
      >
        <label>
          Proposed operational capacity
          <TextInput
            name="maximum"
            type="number"
            min={0}
            max={maximum}
            step={1}
            required
          />
        </label>
        <label>
          Proposed registration state
          <Select name="enabled">
            <option value="false">Disabled</option>
            <option value="true">Enabled</option>
          </Select>
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? 'Reviewing…' : 'Review change'}
        </Button>
      </form>
      {error && (
        <p role="alert">
          Unable to review this change. Reload the current policy and try again.
        </p>
      )}
      {preview && (
        <div>
          <h3>Projected impact</h3>
          <Capacity data={preview.data} />
          <p>
            Existing accounts and sign-in access are unaffected by capacity
            changes.
          </p>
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

export function RegistrationAdministration() {
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<'proposals' | 'history'>('proposals');
  const [offset, setOffset] = useState(0);
  const status = useAdmin('registration.status', {}, revision);
  const records = useAdmin('registration.' + tab, { offset }, revision);
  const policy = obj(status?.policy);
  const rows = items(records?.rows);
  const reload = () => setRevision((current) => current + 1);
  return (
    <Status result={status}>
      <section
        className="admin-surface admin-directory"
        aria-labelledby="registration-policy"
      >
        <h2 id="registration-policy" className="admin-card-title">
          Registration policy
        </h2>
        <dl className="admin-metrics">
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
            <dt>Policy gates</dt>
            <dd>{status?.effectiveOpen ? 'Open' : 'Closed'}</dd>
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
      <section
        className="admin-surface admin-directory"
        aria-labelledby="registration-capacity"
      >
        <h2 id="registration-capacity" className="admin-card-title">
          Member capacity
        </h2>
        <Capacity data={status ?? {}} />
      </section>
      {status?.canManage === true &&
        typeof status.environmentMaximum === 'number' && (
          <section
            className="admin-surface admin-directory"
            aria-labelledby="registration-proposal"
          >
            <h2 id="registration-proposal" className="admin-card-title">
              Propose a change
            </h2>
            <ProposedChange
              key={str(policy.revision)}
              maximum={status.environmentMaximum}
              revision={str(policy.revision)}
              onSaved={reload}
            />
          </section>
        )}
      <section
        className="admin-surface admin-directory"
        aria-labelledby="registration-history"
      >
        <h2 id="registration-history" className="admin-card-title">
          Policy changes
        </h2>
        <div className="admin-actions">
          <Button
            variant="secondary"
            aria-pressed={tab === 'proposals'}
            onClick={() => {
              setTab('proposals');
              setOffset(0);
            }}
          >
            Proposals
          </Button>
          <Button
            variant="secondary"
            aria-pressed={tab === 'history'}
            onClick={() => {
              setTab('history');
              setOffset(0);
            }}
          >
            Policy history
          </Button>
        </div>
        <Status result={records}>
          {tab === 'proposals' ? (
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
                          Review capacity and registration state before
                          approving this proposal.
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
    </Status>
  );
}
