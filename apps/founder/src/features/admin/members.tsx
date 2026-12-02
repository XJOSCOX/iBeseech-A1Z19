'use client';

import { Check, ChevronDown, ListFilter, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button, IconButton, TextInput } from '@/components/ui/controls';
import {
  ListView,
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
  '': 'All statuses',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  BANNED: 'Banned',
  DEACTIVATED: 'Deactivated',
  PENDING_DELETION: 'Pending deletion',
};

function MemberFilters({
  state: { query, search, status },
}: {
  state: ReturnType<typeof useList>;
}) {
  const [expanded, setExpanded] = useState(false);
  const panel = useId();
  const control = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded) return;
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !control.current?.contains(event.target)
      )
        setExpanded(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setExpanded(false);
      if (control.current?.contains(document.activeElement))
        toggle.current?.focus();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [expanded]);

  function apply(nextStatus: string) {
    search(query, nextStatus);
    setExpanded(false);
    toggle.current?.focus();
  }

  return (
    <div className="member-filters">
      <div className="member-toolbar">
        <div className="member-filter-control" ref={control}>
          <Button
            ref={toggle}
            className="member-filter-toggle"
            variant="secondary"
            aria-expanded={expanded}
            aria-controls={panel}
            onClick={() => setExpanded((open) => !open)}
          >
            <ListFilter size={16} aria-hidden="true" />
            <span>Filters</span>
            {status && (
              <span className="member-filter-selection">
                {memberStatuses[status]}
              </span>
            )}
            <ChevronDown
              className="member-filter-chevron"
              size={14}
              aria-hidden="true"
            />
          </Button>
          <div
            id={panel}
            className="member-filter-panel"
            hidden={!expanded}
            role="group"
            aria-label="Account status"
          >
            <p>Account status</p>
            {Object.entries(memberStatuses).map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={value === status}
                onClick={() => apply(value)}
              >
                {label}
                {value === status && <Check aria-hidden="true" size={16} />}
              </button>
            ))}
          </div>
        </div>
        <form
          className="member-search"
          role="search"
          aria-label="Member search"
          onSubmit={(event) => {
            event.preventDefault();
            search(
              str(new FormData(event.currentTarget).get('query')).trim(),
              status,
            );
          }}
        >
          <TextInput
            type="search"
            name="query"
            aria-label="Account ID"
            placeholder="Search by account ID"
            defaultValue={query}
            maxLength={120}
          />
          <IconButton type="submit" aria-label="Search" title="Search">
            <Search size={18} aria-hidden="true" />
          </IconButton>
        </form>
      </div>
    </div>
  );
}

export function MemberAdministration() {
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
              { label: 'Actor', cell: (row) => str(row.actor) || 'â€”' },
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
      filters={<MemberFilters state={state} />}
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
