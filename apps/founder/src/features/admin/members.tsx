'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/controls';
import { staffMfaRenewed, type StaffResponse } from '@/features/access/client';
import { DirectoryFilters } from './directory-filters';
import {
  ListView,
  command,
  RecordStatus,
  Status,
  Table,
  items,
  obj,
  pageSize,
  str,
  useAdmin,
  useList,
  when,
} from './shared';

const memberStatuses: Record<string, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  BANNED: 'Banned',
  DEACTIVATED: 'Deactivated',
  PENDING_DELETION: 'Pending deletion',
};

function MemberIdentity({ accountId }: { accountId: string }) {
  const [result, setResult] = useState<StaffResponse>();
  useEffect(() => {
    let sequence = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    function load() {
      const request = ++sequence;
      const started = Date.now();
      clearTimeout(timeout);
      setResult(undefined);
      void command('member.identity', { id: accountId }).then((response) => {
        if (request !== sequence) return;
        if (!response.ok) {
          setResult(response);
          return;
        }
        const remaining =
          typeof response.remainingMs === 'number'
            ? response.remainingMs - (Date.now() - started)
            : 0;
        const renew = () =>
          setResult({ ok: false, error: 'recent_mfa_required' });
        if (remaining <= 0) {
          renew();
          return;
        }
        setResult(response);
        timeout = setTimeout(renew, remaining);
      });
    }
    load();
    window.addEventListener(staffMfaRenewed, load);
    return () => {
      sequence++;
      clearTimeout(timeout);
      window.removeEventListener(staffMfaRenewed, load);
    };
  }, [accountId]);

  return (
    <section aria-labelledby="member-identity-heading">
      <h3 id="member-identity-heading">Member identity</h3>
      {result?.ok ? (
        <dl className="admin-metrics admin-record-details">
          <div>
            <dt>Profile name</dt>
            <dd>{str(result.name) || 'Unavailable'}</dd>
          </div>
          <div>
            <dt>Verified email</dt>
            <dd>{str(result.email) || 'Unavailable'}</dd>
          </div>
          <div>
            <dt>Last sign-in</dt>
            <dd>{when(result.lastSignInAt)}</dd>
          </div>
        </dl>
      ) : (
        <p className="admin-state" role="status">
          {!result
            ? 'Loading member identity…'
            : result.error === 'recent_mfa_required'
              ? 'Renew MFA to view member identity.'
              : 'Member identity is unavailable.'}
        </p>
      )}
    </section>
  );
}

export function MemberAdministration({ founder }: { founder: boolean }) {
  const state = useList();
  const [selected, setSelected] = useState('');
  const [offset, setOffset] = useState(0);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const list = useAdmin(
    'member.list',
    { query: state.query, status: state.status, offset: state.offset },
    0,
  );
  const detail = useAdmin(
    selected ? 'member.detail' : '',
    { id: selected || undefined, offset },
    0,
  );
  const member = obj(detail?.member);
  const history = items(detail?.rows);
  useEffect(() => {
    if (selected) detailHeading.current?.focus();
  }, [selected]);
  if (selected)
    return (
      <div className="admin-surface admin-directory">
        <div className="admin-card-heading">
          <h2 className="admin-card-title" ref={detailHeading} tabIndex={-1}>
            Member details
          </h2>
          <Button variant="secondary" onClick={() => setSelected('')}>
            Back to members
          </Button>
        </div>
        <Status result={detail}>
          <dl className="admin-record-summary">
            <div className="admin-record-details">
              <dt>Account status</dt>
              <dd>
                <RecordStatus value={member.status} />
              </dd>
            </div>
            <div className="admin-record-details">
              <dt>Eligibility</dt>
              <dd>
                <RecordStatus
                  value={member.eligible === true ? 'eligible' : 'not_eligible'}
                />
              </dd>
            </div>
            <div className="admin-record-details">
              <dt>Profile onboarding</dt>
              <dd>
                <RecordStatus value={member.onboardingStatus} />
              </dd>
            </div>
          </dl>
          {founder && <MemberIdentity key={selected} accountId={selected} />}
          <h3>Account record</h3>
          <dl className="admin-metrics admin-record-details">
            <div>
              <dt>Account ID</dt>
              <dd className="admin-reference">{str(member.id)}</dd>
            </div>
            <div>
              <dt>Registered</dt>
              <dd>{when(member.registeredAt)}</dd>
            </div>
            <div>
              <dt>Onboarding completed</dt>
              <dd>
                {member.onboardingCompletedAt
                  ? when(member.onboardingCompletedAt)
                  : 'Not yet completed'}
              </dd>
            </div>
          </dl>
          <h3>Administrative history</h3>
          <Table
            responsive
            data={history.slice(0, pageSize)}
            empty="No authorized history available."
            columns={[
              { label: 'Action', cell: (row) => str(row.action) },
              { label: 'Actor', cell: (row) => str(row.actor) || '\u2014' },
              { label: 'Outcome', cell: (row) => str(row.outcome) },
              { label: 'Date', cell: (row) => when(row.at) },
            ]}
          />
          {(offset > 0 || history.length > pageSize) && (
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
                disabled={history.length <= pageSize}
                onClick={() => setOffset(offset + pageSize)}
              >
                Next
              </Button>
            </div>
          )}
        </Status>
      </div>
    );
  return (
    <ListView
      heading="Member directory"
      result={list}
      label="Account ID"
      state={state}
      filters={
        <DirectoryFilters
          state={state}
          queryLabel="Account ID"
          placeholder="Search by account ID"
          statuses={memberStatuses}
        />
      }
      empty="No matching members."
      columns={[
        {
          label: 'Account ID',
          cell: (row) => (
            <button
              className="admin-record-link"
              type="button"
              aria-label={`View member ${str(row.id)}`}
              onClick={() => {
                setSelected(str(row.id));
                setOffset(0);
              }}
            >
              {str(row.id)}
            </button>
          ),
        },
        { label: 'Status', cell: (row) => <RecordStatus value={row.status} /> },
        {
          label: 'Eligible',
          cell: (row) => (row.eligible === true ? 'Yes' : 'No'),
        },
        {
          label: 'Onboarding',
          cell: (row) => (
            <RecordStatus
              value={row.onboardingCompletedAt ? 'complete' : 'incomplete'}
            />
          ),
        },
        { label: 'Registered', cell: (row) => when(row.registeredAt) },
      ]}
    />
  );
}
