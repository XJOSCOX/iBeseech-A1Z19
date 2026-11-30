'use client';

import { useState } from 'react';
import { Button, Select, TextInput } from '@/components/ui/controls';
import {
  command,
  Confirm,
  items,
  ListView,
  obj,
  pageSize,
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

export function PackageAdministration({ actorId }: { actorId: string }) {
  const state = useList();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const [offset, setOffset] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const result = useAdmin(
    'packages.list',
    { query: state.query, offset: state.offset },
    revision,
  );
  const detail = useAdmin(
    'package.detail',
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
  return (
    <>
      {result?.canCreate === true && (
        <div className="admin-actions">
          <Confirm
            title="Create custom package"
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
        </div>
      )}
      <ListView
        state={state}
        result={result}
        label="Search packages"
        empty="No packages match this search."
        columns={[
          {
            label: 'Package',
            cell: (row) => (
              <Button
                variant="secondary"
                onClick={() => {
                  setSelected(str(row.id));
                  setOffset(0);
                }}
              >
                {label(str(row.key))}
              </Button>
            ),
          },
          {
            label: 'Type',
            cell: (row) => (row.predefined ? 'Predefined' : 'Custom'),
          },
          {
            label: 'Scope',
            cell: (row) => [row.scope, row.scopeId].filter(Boolean).join(' · '),
          },
          {
            label: 'Status',
            cell: (row) =>
              row.archived
                ? 'Archived'
                : row.disabled
                  ? 'Disabled'
                  : 'Available for review',
          },
        ]}
      />
      {selected && (
        <div className="admin-surface">
          <Status result={detail}>
            <h2>{label(str(metadata.key))}</h2>
            {metadata.predefined === true &&
              !words(metadata.mapping).length && (
                <p>
                  No permissions are enabled for this predefined package yet.
                </p>
              )}
            <p>
              {String(detail?.pinnedStaff ?? 0)} visible staff with assignments
              pinned to earlier versions. Publication does not change existing
              assignments.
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
                        Approved permissions:{' '}
                        {words(metadata.mapping).join(', ')}
                      </p>
                    ) : (
                      capabilityInput
                    )}
                  </Confirm>
                )}
              {metadata.canEdit === true &&
                metadata.hasCurrentVersion === true && (
                  <Confirm
                    title="Disable package"
                    onDone={refresh}
                    onSubmit={() =>
                      command('package.disable', { id: selected })
                    }
                  >
                    <p>
                      Retire published versions and remove their assigned
                      authority immediately?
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
              data={versions}
              empty="No versions yet."
              columns={[
                { label: 'Version', cell: (row) => String(row.version) },
                {
                  label: 'Permissions',
                  cell: (row) => words(row.capabilities).join(', '),
                },
                {
                  label: 'State',
                  cell: (row) =>
                    row.retiredAt
                      ? 'Retired'
                      : row.publishedAt
                        ? 'Published'
                        : row.approval
                          ? 'Approved draft'
                          : 'Draft',
                },
                { label: 'Author', cell: (row) => str(row.draftedBy) },
                {
                  label: 'Actions',
                  cell: (row) => (
                    <div className="admin-actions">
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
              data={items(detail?.assignments).slice(0, pageSize)}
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
            {(offset > 0 || items(detail?.assignments).length > pageSize) && (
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
                  disabled={items(detail?.assignments).length <= pageSize}
                  onClick={() => setOffset(offset + pageSize)}
                >
                  Next assignments
                </Button>
              </div>
            )}
          </Status>
        </div>
      )}
    </>
  );
}
