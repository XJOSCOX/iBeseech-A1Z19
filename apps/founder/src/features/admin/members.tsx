'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/controls';
import {
  ListView,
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

export function MemberAdministration() {
  const state = useList();
  const [selected, setSelected] = useState('');
  const [offset, setOffset] = useState(0);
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
  if (selected)
    return (
      <div className="admin-surface">
        <Button variant="secondary" onClick={() => setSelected('')}>
          Back to members
        </Button>
        <Status result={detail}>
          <h2>Member details</h2>
          <dl className="admin-metrics">
            <div>
              <dt>Account ID</dt>
              <dd>{str(member.id)}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{str(member.status)}</dd>
            </div>
            <div>
              <dt>Registered</dt>
              <dd>{when(member.registeredAt)}</dd>
            </div>
            <div>
              <dt>Eligible</dt>
              <dd>{member.eligible === true ? 'Yes' : 'No'}</dd>
            </div>
            <div>
              <dt>Onboarding completed</dt>
              <dd>{when(member.onboardingCompletedAt)}</dd>
            </div>
            <div>
              <dt>Profile onboarding</dt>
              <dd>
                {member.onboardingStatus === 'complete'
                  ? 'Complete'
                  : member.onboardingStatus === 'in_progress'
                    ? 'In progress'
                    : member.onboardingStatus === 'not_started'
                      ? 'Not started'
                      : 'Unavailable'}
              </dd>
            </div>
          </dl>
          <h3>Administrative history</h3>
          <Table
            data={history.slice(0, pageSize)}
            empty="No authorized history available."
            columns={[
              { label: 'Action', cell: (row) => str(row.action) },
              { label: 'Actor', cell: (row) => str(row.actor) || '—' },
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
      result={list}
      label="Account ID"
      state={state}
      statuses={[
        'ACTIVE',
        'SUSPENDED',
        'BANNED',
        'DEACTIVATED',
        'PENDING_DELETION',
      ]}
      empty="No matching members."
      columns={[
        {
          label: 'Account ID',
          cell: (row) => (
            <Button
              variant="secondary"
              onClick={() => {
                setSelected(str(row.id));
                setOffset(0);
              }}
            >
              {str(row.id)}
            </Button>
          ),
        },
        { label: 'Status', cell: (row) => str(row.status) },
        { label: 'Registered', cell: (row) => when(row.registeredAt) },
      ]}
    />
  );
}
