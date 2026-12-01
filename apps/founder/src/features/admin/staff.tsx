'use client';

import { useState } from 'react';
import { Button, Checkbox, Select, TextInput } from '@/components/ui/controls';
import { staffRequest } from '@/features/access/client';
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
} from './shared';

const capacityRoles = [
  ['total', 'All staff'],
  ['founder', 'Founder'],
  ['administrator', 'Administrators'],
  ['moderator', 'Moderators'],
  ['reviewer', 'Reviewers'],
] as const;
const registrationModes = [
  ['closed', 'Closed'],
  ['invite_only', 'Invitation only'],
  ['open', 'Open for applications'],
] as const;

function StaffCapacitySettings() {
  const [revision, setRevision] = useState(0);
  const capacity = useAdmin('capacity.view', {}, revision);
  const limits = obj(capacity?.limits);
  const ceilings = obj(capacity?.ceilings);
  const occupancy = obj(capacity?.occupancy);
  return (
    <section className="admin-surface" aria-labelledby="staff-capacity-title">
      <h2 id="staff-capacity-title">Staff registration and capacity</h2>
      <Status result={capacity}>
        <p>
          Registration mode:{' '}
          {registrationModes.find(([mode]) => mode === capacity?.mode)?.[1]}
        </p>
        <Table
          data={capacityRoles.map(([role, label]) => ({ role, label }))}
          empty="Staff capacity is unavailable."
          columns={[
            { label: 'Role', cell: (row) => str(row.label) },
            {
              label: 'Occupied',
              cell: (row) => Number(occupancy[str(row.role)]),
            },
            { label: 'Limit', cell: (row) => Number(limits[str(row.role)]) },
            {
              label: 'Remaining',
              cell: (row) =>
                Math.max(
                  0,
                  Math.min(
                    Number(limits.total) - Number(occupancy.total),
                    Number(limits[str(row.role)]) -
                      Number(occupancy[str(row.role)]),
                  ),
                ),
            },
          ]}
        />
        {capacity?.recent === true && (
          <Confirm
            title="Change registration settings"
            onSubmit={(form) => {
              const input = values(form);
              return command('capacity.save', {
                mode: input.mode,
                limits: Object.fromEntries(
                  capacityRoles
                    .filter(([role]) => role !== 'founder')
                    .map(([role]) => [role, Number(input[role])]),
                ),
              });
            }}
            onDone={() => setRevision((value) => value + 1)}
          >
            <label>
              Registration mode
              <Select name="mode" defaultValue={str(capacity.mode)}>
                {registrationModes
                  .slice(
                    0,
                    registrationModes.findIndex(
                      ([mode]) => mode === capacity.maximumMode,
                    ) + 1,
                  )
                  .map(([mode, label]) => (
                    <option key={mode} value={mode}>
                      {label}
                    </option>
                  ))}
              </Select>
            </label>
            {capacityRoles
              .filter(([role]) => role !== 'founder')
              .map(([role, label]) => (
                <label key={role}>
                  {label} limit
                  <TextInput
                    name={role}
                    type="number"
                    min={0}
                    max={Number(ceilings[role])}
                    defaultValue={Number(limits[role])}
                    required
                  />
                </label>
              ))}
            <p>
              Pending and suspended accounts count toward limits. Changes
              preserve existing accounts.
            </p>
          </Confirm>
        )}
      </Status>
    </section>
  );
}

export function StaffAdministration({
  founder,
  canSeeInvitations = false,
  invitationsOnly = false,
}: {
  founder: boolean;
  canSeeInvitations?: boolean;
  invitationsOnly?: boolean;
}) {
  const [tab, setTab] = useState(invitationsOnly ? 'Invitations' : 'Directory');
  const [selected, setSelected] = useState('');
  const [invitation, setInvitation] = useState('');
  const [invitationEmail, setInvitationEmail] = useState('');
  const [revision, setRevision] = useState(0);
  const staff = useList();
  const inviteList = useList();
  const [grantOffset, setGrantOffset] = useState(0);
  const [packageGrant, setPackageGrant] = useState(false);
  const list = useAdmin(
    tab === 'Directory'
      ? 'staff.list'
      : tab === 'Invitations'
        ? 'invitation.list'
        : 'catalog',
    tab === 'Invitations'
      ? { offset: inviteList.offset }
      : { query: staff.query, status: staff.status, offset: staff.offset },
    revision,
  );
  const detail = useAdmin(
    'staff.detail',
    { id: selected || undefined, offset: grantOffset },
    revision,
  );
  const catalog = useAdmin('catalog', {}, revision);
  const [packageQuery, setPackageQuery] = useState('');
  const packages = useAdmin('packages.list', { query: packageQuery }, revision);
  const current = obj(detail?.staff);
  const refresh = () => setRevision((value) => value + 1);
  const canRole = current.canRole === true;
  const canGrant = current.canGrant === true;
  const [selectedPackage, setSelectedPackage] = useState('');
  const versions = useAdmin(
    'package.detail',
    { id: selectedPackage || undefined },
    revision,
  );

  return (
    <>
      {!invitationsOnly && (
        <div className="admin-actions" aria-label="Staff administration views">
          {(canSeeInvitations
            ? ['Directory', 'Invitations', 'Permissions']
            : ['Directory', 'Permissions']
          ).map((view) => (
            <Button
              key={view}
              aria-pressed={tab === view}
              variant={tab === view ? 'primary' : 'secondary'}
              onClick={() => {
                setTab(view);
                setSelected('');
                setInvitation('');
              }}
            >
              {view}
            </Button>
          ))}
        </div>
      )}
      {tab === 'Directory' && (
        <ListView
          state={staff}
          result={list}
          label="Staff ID, role, or exact email"
          statuses={['active', 'pending', 'disabled', 'expired']}
          empty="No staff match these filters."
          columns={[
            {
              label: 'Staff ID',
              cell: (row) => (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSelected(str(row.id));
                    setGrantOffset(0);
                  }}
                >
                  {str(row.id)}
                </Button>
              ),
            },
            { label: 'Role', cell: (row) => str(row.role) },
            {
              label: 'Status',
              cell: (row) => (
                <span className="admin-status">{str(row.status)}</span>
              ),
            },
            { label: 'Department', cell: (row) => str(row.department) || '—' },
          ]}
        />
      )}
      {tab === 'Invitations' && (
        <>
          {founder && <StaffCapacitySettings />}
          <div className="admin-surface">
            {invitationEmail && (
              <p role="status">
                Application selected. Open Create invitation to assign a role.
              </p>
            )}
            {list?.canInvite === true && (
              <Confirm
                title="Create invitation"
                onSubmit={(form) => staffRequest('invite', values(form))}
                onDone={(result) => {
                  setInvitation(str(result.invitation));
                  setInvitationEmail('');
                  refresh();
                }}
              >
                <label>
                  Staff email
                  <TextInput
                    key={invitationEmail}
                    name="email"
                    type="email"
                    defaultValue={invitationEmail}
                    required
                  />
                </label>
                <label>
                  Role
                  <Select name="role">
                    {(founder
                      ? ['reviewer', 'moderator', 'administrator']
                      : ['reviewer', 'moderator']
                    ).map((role) => (
                      <option key={role}>{role}</option>
                    ))}
                  </Select>
                </label>
                <label>
                  Department reference
                  <TextInput name="department" />
                </label>
                <label>
                  Invitation expires after (hours)
                  <TextInput
                    name="expiresHours"
                    type="number"
                    min={1}
                    max={168}
                    defaultValue={24}
                    required
                  />
                </label>
              </Confirm>
            )}
            {invitation && (
              <p role="status">
                Share this code privately with the intended recipient.{' '}
                <code>{invitation}</code>
              </p>
            )}
            <Status result={list}>
              <Table
                data={items(list?.rows).slice(0, pageSize)}
                empty="No invitations in this scope."
                columns={[
                  { label: 'Role', cell: (row) => str(row.role) },
                  { label: 'Status', cell: (row) => str(row.status) },
                  {
                    label: 'Department',
                    cell: (row) => str(row.department) || '—',
                  },
                  { label: 'Expires', cell: (row) => when(row.expires) },
                  {
                    label: 'Action',
                    cell: (row) =>
                      row.canRevoke === true && (
                        <Confirm
                          title="Revoke invitation"
                          onSubmit={() =>
                            command('invitation.revoke', { id: row.id })
                          }
                          onDone={refresh}
                        >
                          <p>Revoke this pending invitation?</p>
                        </Confirm>
                      ),
                  },
                ]}
              />
              <div className="admin-actions">
                <Button
                  variant="secondary"
                  disabled={!inviteList.offset}
                  onClick={() =>
                    inviteList.setOffset(inviteList.offset - pageSize)
                  }
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={items(list?.rows).length <= pageSize}
                  onClick={() =>
                    inviteList.setOffset(inviteList.offset + pageSize)
                  }
                >
                  Next
                </Button>
              </div>
            </Status>
            {founder && (
              <StaffApplications
                onSelect={setInvitationEmail}
                revision={revision}
              />
            )}
          </div>
        </>
      )}
      {tab === 'Permissions' && (
        <div className="admin-surface">
          <Status result={list}>
            <Table
              data={items(list?.rows)}
              empty="No registered permissions."
              columns={[
                { label: 'Permission', cell: (row) => str(row.id) },
                {
                  label: 'Availability',
                  cell: (row) =>
                    row.enabled === true
                      ? 'Available'
                      : 'Reserved for later work',
                },
                {
                  label: 'Eligible roles',
                  cell: (row) =>
                    Array.isArray(row.roles) ? row.roles.join(', ') : '—',
                },
                {
                  label: 'Authentication',
                  cell: (row) =>
                    row.recent === true
                      ? 'Recent MFA'
                      : 'Current staff session',
                },
              ]}
            />
          </Status>
        </div>
      )}
      {selected && (
        <div className="admin-surface">
          <Status result={detail}>
            <h2>Staff account</h2>
            <p className="admin-reference">{selected}</p>
            <p>
              {str(current.role)} · {str(current.status)}
            </p>
            <div className="admin-actions">
              {canRole && current.status === 'active' && (
                <>
                  <Confirm
                    title="Change role"
                    onSubmit={(form) =>
                      command('staff.role', { id: selected, ...values(form) })
                    }
                    onDone={refresh}
                  >
                    <label>
                      New role
                      <Select name="role" defaultValue={str(current.role)}>
                        {(founder
                          ? ['reviewer', 'moderator', 'administrator']
                          : ['reviewer', 'moderator']
                        ).map((role) => (
                          <option key={role}>{role}</option>
                        ))}
                      </Select>
                    </label>
                    <label>
                      Role expires at
                      <TextInput type="datetime-local" name="expiresAt" />
                    </label>
                  </Confirm>
                  <Confirm
                    title="Disable staff access"
                    onSubmit={() => command('staff.disable', { id: selected })}
                    onDone={refresh}
                  >
                    <p>
                      Disable this staff account and revoke its active sessions
                      and grants?
                    </p>
                  </Confirm>
                </>
              )}
              {canRole && current.status !== 'active' && (
                <Confirm
                  title="Enable staff access"
                  onSubmit={(form) =>
                    command('staff.enable', { id: selected, ...values(form) })
                  }
                  onDone={refresh}
                >
                  <label>
                    Role expires at
                    <TextInput type="datetime-local" name="expiresAt" />
                  </label>
                </Confirm>
              )}
              {current.canRevokeSessions === true && (
                <Confirm
                  title="Revoke staff sessions"
                  onSubmit={() => command('staff.sessions', { id: selected })}
                  onDone={refresh}
                >
                  <p>Revoke all sessions for this staff account?</p>
                </Confirm>
              )}
              {canGrant && (
                <Confirm
                  title="Assign access"
                  onDone={refresh}
                  onSubmit={(form) =>
                    command('grant.issue', { id: selected, ...values(form) })
                  }
                >
                  <label>
                    Assignment type
                    <Select
                      value={packageGrant ? 'package' : 'direct'}
                      onChange={(event) =>
                        setPackageGrant(event.target.value === 'package')
                      }
                    >
                      <option value="direct">Direct permission</option>
                      <option value="package">Published package</option>
                    </Select>
                  </label>
                  {packageGrant ? (
                    <>
                      <label>
                        Search packages
                        <TextInput
                          value={packageQuery}
                          onChange={(event) =>
                            setPackageQuery(event.target.value)
                          }
                        />
                      </label>
                      <label>
                        Package
                        <Select
                          value={selectedPackage}
                          onChange={(event) =>
                            setSelectedPackage(event.target.value)
                          }
                          required
                        >
                          <option value="">Choose package</option>
                          {items(packages?.rows).map((row) => (
                            <option key={str(row.id)} value={str(row.id)}>
                              {str(row.key)}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label>
                        Published version
                        <Select name="version" required>
                          <option value="">Choose version</option>
                          {items(versions?.versions)
                            .filter((row) => row.publishedAt && !row.retiredAt)
                            .map((row) => (
                              <option key={str(row.id)} value={str(row.id)}>
                                Version {String(row.version)}
                              </option>
                            ))}
                        </Select>
                      </label>
                    </>
                  ) : (
                    <label>
                      Permission
                      <Select name="capability" required>
                        <option value="">Choose permission</option>
                        {items(catalog?.rows)
                          .filter(
                            (row) =>
                              row.enabled === true &&
                              Array.isArray(row.roles) &&
                              row.roles.includes(current.role),
                          )
                          .map((row) => (
                            <option key={str(row.id)}>{str(row.id)}</option>
                          ))}
                      </Select>
                    </label>
                  )}
                  <ScopeFields />
                  <label>
                    Expires at
                    <TextInput type="datetime-local" name="expiresAt" />
                  </label>
                  {founder && (
                    <Checkbox name="mayDelegate" value="true">
                      Allow explicit delegation
                    </Checkbox>
                  )}
                </Confirm>
              )}
            </div>
            <h3>Effective permissions</h3>
            <Table
              data={items(detail?.effective)}
              empty="No active scoped grants."
              columns={[
                { label: 'Permission', cell: (row) => str(row.capability) },
                { label: 'Source', cell: (row) => str(row.source) },
                {
                  label: 'Scope',
                  cell: (row) =>
                    [row.scope, row.scopeId].filter(Boolean).join(' · '),
                },
                { label: 'Expires', cell: (row) => when(row.expiresAt) },
              ]}
            />
            <h3>Assignment history</h3>
            <Table
              data={items(detail?.grants).slice(0, pageSize)}
              empty="No grant history."
              columns={[
                {
                  label: 'Assignment',
                  cell: (row) => str(row.capability) || str(row.version),
                },
                { label: 'Granted by', cell: (row) => str(row.grantedBy) },
                {
                  label: 'Parent grant',
                  cell: (row) => str(row.parent) || '—',
                },
                {
                  label: 'Status',
                  cell: (row) =>
                    row.revokedAt ? 'Revoked' : when(row.expiresAt),
                },
                {
                  label: 'Action',
                  cell: (row) =>
                    row.canRevoke === true && (
                      <Confirm
                        title="Revoke grant"
                        onSubmit={() => command('grant.revoke', { id: row.id })}
                        onDone={refresh}
                      >
                        <p>Revoke this assignment immediately?</p>
                      </Confirm>
                    ),
                },
              ]}
            />
            {(grantOffset > 0 || items(detail?.grants).length > pageSize) && (
              <div className="admin-actions">
                <Button
                  variant="secondary"
                  disabled={!grantOffset}
                  onClick={() => setGrantOffset(grantOffset - pageSize)}
                >
                  Previous assignments
                </Button>
                <Button
                  variant="secondary"
                  disabled={items(detail?.grants).length <= pageSize}
                  onClick={() => setGrantOffset(grantOffset + pageSize)}
                >
                  Next assignments
                </Button>
              </div>
            )}
            <h3>Staff audit history</h3>
            <Table
              data={items(detail?.history)}
              empty="No staff changes recorded."
              columns={[
                { label: 'Action', cell: (row) => str(row.action) },
                { label: 'Actor', cell: (row) => str(row.actor) || 'System' },
                { label: 'When', cell: (row) => when(row.at) },
                { label: 'Outcome', cell: (row) => str(row.outcome) },
              ]}
            />
          </Status>
        </div>
      )}
    </>
  );
}

function StaffApplications({
  onSelect,
  revision,
}: {
  onSelect: (email: string) => void;
  revision: number;
}) {
  const [offset, setOffset] = useState(0);
  const result = useAdmin('staff.applications', { offset }, revision);
  const rows = items(result?.rows);
  return (
    <section className="admin-surface" aria-label="Staff applications">
      <h2>Staff applications</h2>
      <Status result={result}>
        <Table
          data={rows.slice(0, pageSize)}
          empty="No pending staff applications."
          columns={[
            { label: 'Name', cell: (row) => str(row.name) },
            { label: 'Email', cell: (row) => str(row.email) },
            { label: 'Received', cell: (row) => when(row.appliedAt) },
            {
              label: 'Action',
              cell: (row) => (
                <Button
                  variant="secondary"
                  onClick={() => onSelect(str(row.email))}
                >
                  Use for invitation
                </Button>
              ),
            },
          ]}
        />
        <div className="admin-actions">
          <Button
            variant="secondary"
            disabled={!offset}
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
      </Status>
    </section>
  );
}
