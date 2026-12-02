'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Select, TextInput } from '@/components/ui/controls';
import {
  command,
  Confirm,
  items,
  ListView,
  obj,
  pageSize,
  RecordStatus,
  type Row,
  ScopeFields,
  Status,
  str,
  Table,
  useAdmin,
  useList,
  values,
  when,
  words,
} from './shared';

const label = (key: string) =>
  key
    .replace(/^custom-/, '')
    .split('-')
    .map((part) => (part ? part[0]?.toUpperCase() + part.slice(1) : ''))
    .join(' ');

const packageStatus = (row: Row) =>
  row.archived === true
    ? 'archived'
    : row.disabled === true
      ? 'disabled'
      : row.hasCurrentVersion === true
        ? 'published'
        : 'no_published_version';

const packageScope = (row: Row) =>
  [label(str(row.scope)), str(row.scopeId)].filter(Boolean).join(' · ') || '—';

export function PackageAdministration({ actorId }: { actorId: string }) {
  const state = useList();
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Row>();
  const selected = str(selection?.id);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const openedPackage = useRef<HTMLButtonElement>(null);
  const [openedId, setOpenedId] = useState('');
  const restoreFocus = useRef(false);
  const [offset, setOffset] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const result = useAdmin(
    'packages.list',
    { query: state.query, offset: state.offset },
    revision,
  );
  const detail = useAdmin(
    selected ? 'package.detail' : '',
    { id: selected || undefined, offset },
    revision,
  );
  const catalog = useAdmin('catalog', {}, revision);
  const metadata = obj(detail?.package);
  const assignable = items(catalog?.rows).filter(
    (permission) =>
      permission.enabled === true && permission.packageAllowed === true,
  );
  const versions = items(detail?.versions);
  const assignments = items(detail?.assignments);
  const selectedKey = str(selection?.key);
  useEffect(() => {
    if (selected) detailHeading.current?.focus();
    else if (restoreFocus.current) {
      openedPackage.current?.focus();
      restoreFocus.current = false;
    }
  }, [selected]);
  const capabilityInput = (
    <label>
      Registered permissions
      <Select
        name="capabilities"
        multiple
        size={Math.min(6, Math.max(2, assignable.length))}
        required
      >
        {assignable.map((permission) => (
          <option key={str(permission.id)}>{str(permission.id)}</option>
        ))}
      </Select>
    </label>
  );
  if (!selection)
    return (
      <ListView
        heading="Access packages"
        action={
          result?.canCreate === true ? (
            <Confirm
              title="Create custom package"
              variant="primary"
              onDone={refresh}
              onSubmit={(form) => {
                const input = values(form);
                return command('package.draft', {
                  ...input,
                  key: `custom-${str(input.key)}`,
                });
              }}
            >
              <label>
                Package key
                <TextInput
                  name="key"
                  required
                  pattern="[a-z0-9-]{1,56}"
                  placeholder="example-team"
                />
              </label>
              <ScopeFields />
              {capabilityInput}
            </Confirm>
          ) : undefined
        }
        state={state}
        result={result}
        label="Search packages"
        empty="No packages match this search."
        columns={[
          {
            label: 'Package',
            cell: (row) => (
              <button
                type="button"
                className="admin-record-link admin-record-name"
                ref={str(row.id) === openedId ? openedPackage : undefined}
                onClick={() => {
                  setOpenedId(str(row.id));
                  setSelection(row);
                  setOffset(0);
                }}
              >
                {label(str(row.key))}
              </button>
            ),
          },
          {
            label: 'Type',
            cell: (row) => (row.predefined ? 'Predefined' : 'Custom'),
          },
          { label: 'Scope', cell: packageScope },
          {
            label: 'Status',
            cell: (row) => <RecordStatus value={packageStatus(row)} />,
          },
        ]}
      />
    );

  return (
    <div className="admin-surface admin-directory">
      <div className="admin-card-heading">
        <h2 className="admin-card-title" ref={detailHeading} tabIndex={-1}>
          {label(selectedKey)}
        </h2>
        <Button
          variant="secondary"
          onClick={() => {
            restoreFocus.current = true;
            setSelection(undefined);
          }}
        >
          Back to access packages
        </Button>
      </div>
      <Status result={detail}>
        <dl className="admin-record-summary">
          <div className="admin-record-details">
            <dt>Type</dt>
            <dd>{metadata.predefined === true ? 'Predefined' : 'Custom'}</dd>
          </div>
          <div className="admin-record-details">
            <dt>Scope</dt>
            <dd className="admin-reference">{packageScope(metadata)}</dd>
          </div>
          <div className="admin-record-details">
            <dt>Status</dt>
            <dd>
              <RecordStatus value={packageStatus(metadata)} />
            </dd>
          </div>
          <div className="admin-record-details">
            <dt>Staff assigned</dt>
            <dd>
              {typeof detail?.pinnedStaff === 'number'
                ? detail.pinnedStaff
                : '—'}
            </dd>
          </div>
        </dl>
        {metadata.predefined === true && !words(metadata.mapping).length && (
          <p>No permissions are enabled for this predefined package yet.</p>
        )}
        <p>
          Existing staff assignments stay on their assigned version when a new
          version is published.
        </p>
        <div className="admin-actions">
          {metadata.canEdit === true &&
            (metadata.predefined !== true ||
              words(metadata.mapping).length > 0) && (
              <Confirm
                title="Draft new version"
                onDone={refresh}
                onSubmit={(form) =>
                  command('package.draft', {
                    id: selected,
                    ...(metadata.predefined
                      ? { capabilities: words(metadata.mapping) }
                      : values(form)),
                  })
                }
              >
                {metadata.predefined === true ? (
                  <p>
                    Approved permissions: {words(metadata.mapping).join(', ')}
                  </p>
                ) : (
                  capabilityInput
                )}
              </Confirm>
            )}
          {metadata.canEdit === true && metadata.hasCurrentVersion === true && (
            <Confirm
              title="Disable package"
              onDone={refresh}
              onSubmit={() => command('package.disable', { id: selected })}
            >
              <p>
                Retire published versions and remove their assigned authority
                immediately?
              </p>
            </Confirm>
          )}
          {metadata.canEdit === true && metadata.predefined !== true && (
            <Confirm
              title="Archive package"
              onDone={refresh}
              onSubmit={() => command('package.archive', { id: selected })}
            >
              <p>Archive this package and retire its published versions?</p>
            </Confirm>
          )}
        </div>
        <h3>Version history</h3>
        <Table
          responsive
          data={versions}
          empty="No versions yet."
          columns={[
            { label: 'Version', cell: (row) => String(row.version) },
            {
              label: 'Permissions',
              cell: (row) => (
                <ul className="admin-capability-list">
                  {words(row.capabilities).map((capability) => (
                    <li key={capability}>
                      <code>{capability}</code>
                    </li>
                  ))}
                </ul>
              ),
            },
            {
              label: 'State',
              cell: (row) => (
                <RecordStatus
                  value={
                    row.retiredAt
                      ? 'retired'
                      : row.publishedAt
                        ? 'published'
                        : row.approval
                          ? 'approved_draft'
                          : 'draft'
                  }
                />
              ),
            },
            { label: 'Author', cell: (row) => str(row.draftedBy) || '—' },
            { label: 'Published at', cell: (row) => when(row.publishedAt) },
            {
              label: 'Actions',
              cell: (row) => (
                <div className="admin-actions admin-package-actions">
                  {metadata.canApprove === true &&
                    !row.publishedAt &&
                    row.draftedBy !== actorId && (
                      <Confirm
                        title="Approve version"
                        onDone={refresh}
                        onSubmit={() =>
                          command('package.approve', {
                            id: selected,
                            version: row.id,
                          })
                        }
                      >
                        <p>
                          Independently approve this draft and its displayed
                          permissions?
                        </p>
                      </Confirm>
                    )}
                  {metadata.canPublish === true &&
                    !!row.approval &&
                    !row.publishedAt && (
                      <Confirm
                        title="Publish version"
                        onDone={refresh}
                        onSubmit={() =>
                          command('package.publish', {
                            id: selected,
                            version: row.id,
                          })
                        }
                      >
                        <p>
                          Publish the approved version? Existing assignments
                          stay on their current versions.
                        </p>
                      </Confirm>
                    )}
                  {metadata.canEdit === true && (
                    <Confirm
                      title="Duplicate version"
                      onDone={refresh}
                      onSubmit={(form) =>
                        command('package.duplicate', {
                          id: selected,
                          version: row.id,
                          key: `custom-${str(form.get('key'))}`,
                        })
                      }
                    >
                      <label>
                        New package key
                        <TextInput
                          name="key"
                          required
                          pattern="[a-z0-9-]{1,56}"
                        />
                      </label>
                    </Confirm>
                  )}
                </div>
              ),
            },
          ]}
        />
        <h3>Assignment history</h3>
        <Table
          responsive
          data={assignments.slice(0, pageSize)}
          empty="No visible package assignments."
          columns={[
            { label: 'Staff', cell: (row) => str(row.staff) },
            { label: 'Version ID', cell: (row) => str(row.version) },
            { label: 'Assigned by', cell: (row) => str(row.grantedBy) },
            { label: 'Assigned at', cell: (row) => when(row.startsAt) },
            { label: 'Expires', cell: (row) => when(row.expiresAt) },
            { label: 'Revoked', cell: (row) => when(row.revokedAt) },
          ]}
        />
        {(offset > 0 || assignments.length > pageSize) && (
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={!offset}
              onClick={() => setOffset(offset - pageSize)}
            >
              Previous assignments
            </Button>
            <Button
              variant="secondary"
              disabled={assignments.length <= pageSize}
              onClick={() => setOffset(offset + pageSize)}
            >
              Next assignments
            </Button>
          </div>
        )}
      </Status>
    </div>
  );
}
