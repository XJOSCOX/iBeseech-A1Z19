'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { DirectoryFilters } from './directory-filters';
import { Button, Checkbox, Select, TextInput } from '@/components/ui/controls';
import { staffRequest } from '@/features/access/client';
import {
  command,
  Confirm,
  items,
  ListView,
  obj,
  pageSize,
  RecordStatus,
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
    <section
      className="admin-surface admin-directory"
      aria-labelledby="staff-capacity-title"
    >
      <h2 id="staff-capacity-title" className="admin-card-title">
        Staff registration and capacity
      </h2>
      <Status result={capacity}>
        <dl className="admin-metrics admin-record-details">
          <div>
            <dt>Registration mode</dt>
            <dd>
              {registrationModes.find(
                ([mode]) => mode === capacity?.mode,
              )?.[1] ?? 'Unavailable'}
            </dd>
          </div>
          {typeof occupancy.total === 'number' &&
            typeof limits.total === 'number' && (
              <>
                <div>
                  <dt>Staff accounts</dt>
                  <dd>
                    {occupancy.total} / {limits.total}
                  </dd>
                </div>
                <div>
                  <dt>Remaining capacity</dt>
                  <dd>{Math.max(0, limits.total - occupancy.total)}</dd>
                </div>
              </>
            )}
        </dl>
        <Table
          responsive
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

function StaffWorkspaceHeader<View extends string>({
  title,
  description,
  tabsId,
  views,
  tab,
  onSelect,
  action,
}: {
  title: string;
  description: string;
  tabsId: string;
  views: readonly View[];
  tab: View;
  onSelect: (view: View) => void;
  action?: ReactNode;
}) {
  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    const index = views.indexOf(tab);
    let target: number;
    switch (event.key) {
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = views.length - 1;
        break;
      case 'ArrowLeft':
        target = (index + views.length - 1) % views.length;
        break;
      case 'ArrowRight':
        target = (index + 1) % views.length;
        break;
      default:
        return;
    }
    const view = views[target];
    if (!view) return;
    event.preventDefault();
    onSelect(view);
    document.getElementById(tabsId + '-' + view)?.focus();
  }

  return (
    <div className="card staff-workspace">
      <header className="overview-intro staff-workspace-heading">
        <div>
          <h1 id="section-title">{title}</h1>
          <p>{description}</p>
        </div>
        {action}
      </header>
      {views.length > 1 && (
        <div
          className="staff-workspace-tabs"
          role="tablist"
          aria-label={title + ' views'}
          onKeyDown={navigateTabs}
        >
          {views.map((view) => (
            <button
              key={view}
              type="button"
              id={tabsId + '-' + view}
              role="tab"
              aria-selected={tab === view}
              aria-controls={tabsId + '-' + view + '-panel'}
              tabIndex={tab === view ? 0 : -1}
              onClick={() => onSelect(view)}
            >
              {view}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StaffWorkspacePanel({
  tabsId,
  view,
  active,
  children,
}: {
  tabsId: string;
  view: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      id={tabsId + '-' + view + '-panel'}
      aria-labelledby={tabsId + '-' + view}
      role="tabpanel"
      hidden={!active}
      tabIndex={0}
    >
      {children}
    </div>
  );
}

const staffViews = ['Directory', 'Permissions'] as const;
type StaffView = (typeof staffViews)[number];

const staffStatuses = {
  active: 'Active',
  pending: 'Pending',
  disabled: 'Disabled',
  expired: 'Expired',
};

export function StaffAdministration({
  founder,
  title,
  description,
}: {
  founder: boolean;
  title: string;
  description: string;
}) {
  const [tab, setTab] = useState<StaffView>('Directory');
  const tabsId = useId();
  const [selected, setSelected] = useState('');
  const [revision, setRevision] = useState(0);
  const staff = useList();
  const [grantOffset, setGrantOffset] = useState(0);
  const [packageGrant, setPackageGrant] = useState(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const list = useAdmin(
    tab === 'Directory' ? 'staff.list' : '',
    { query: staff.query, status: staff.status, offset: staff.offset },
    revision,
  );
  const detail = useAdmin(
    selected ? 'staff.detail' : '',
    { id: selected || undefined, offset: grantOffset },
    revision,
  );
  const catalog = useAdmin(
    tab === 'Permissions' || selected ? 'catalog' : '',
    {},
    revision,
  );
  const [packageQuery, setPackageQuery] = useState('');
  const packages = useAdmin(
    selected && packageGrant ? 'packages.list' : '',
    { query: packageQuery },
    revision,
  );
  const current = obj(detail?.staff);
  const refresh = () => setRevision((value) => value + 1);
  const canRole = current.canRole === true;
  const canGrant = current.canGrant === true;
  const [selectedPackage, setSelectedPackage] = useState('');
  const versions = useAdmin(
    selected && packageGrant && selectedPackage ? 'package.detail' : '',
    { id: selectedPackage || undefined },
    revision,
  );
  useEffect(() => {
    if (selected) detailHeading.current?.focus();
  }, [selected]);

  function switchView(view: StaffView) {
    if (tab === view) return;
    setTab(view);
    setSelected('');
  }

  return (
    <>
      <StaffWorkspaceHeader
        title={title}
        description={description}
        tabsId={tabsId}
        views={staffViews}
        tab={tab}
        onSelect={switchView}
      />
      <StaffWorkspacePanel
        tabsId={tabsId}
        view="Directory"
        active={tab === 'Directory'}
      >
        {tab === 'Directory' && !selected && (
          <ListView
            heading="Staff accounts"
            state={staff}
            result={list}
            label="Staff ID, role, or exact email"
            filters={
              <DirectoryFilters
                state={staff}
                queryLabel="Staff ID, role, or exact email"
                placeholder="Staff ID, role, or exact email"
                statuses={staffStatuses}
              />
            }
            empty="No staff match these filters."
            columns={[
              {
                label: 'Staff account',
                cell: (row) => (
                  <button
                    type="button"
                    className={
                      row.name
                        ? 'admin-record-link admin-record-name'
                        : 'admin-record-link'
                    }
                    aria-label={`View staff account ${str(row.name) || str(row.id)}`}
                    onClick={() => {
                      setSelected(str(row.id));
                      setPackageGrant(false);
                      setSelectedPackage('');
                      setPackageQuery('');
                      setGrantOffset(0);
                    }}
                  >
                    {str(row.name) || str(row.id)}
                  </button>
                ),
              },
              { label: 'Email', cell: (row) => str(row.email) || '—' },
              { label: 'Role', cell: (row) => str(row.role) },
              {
                label: 'Status',
                cell: (row) => <RecordStatus value={row.status} />,
              },
              {
                label: 'Department',
                cell: (row) => str(row.department) || '—',
              },
              {
                label: 'Last sign-in',
                cell: (row) =>
                  row.lastSignInAt ? when(row.lastSignInAt) : '—',
              },
              {
                label: 'Enrolled',
                cell: (row) =>
                  row.enrolledAt ? when(row.enrolledAt) : 'Not yet enrolled',
              },
              {
                label: 'Access expires',
                cell: (row) =>
                  row.roleUntil ? when(row.roleUntil) : 'No expiry set',
              },
            ]}
          />
        )}
        {selected && (
          <div className="admin-surface admin-directory">
            <div className="admin-card-heading">
              <h2
                className="admin-card-title"
                ref={detailHeading}
                tabIndex={-1}
              >
                Staff account
              </h2>
              <Button variant="secondary" onClick={() => setSelected('')}>
                Back to staff directory
              </Button>
            </div>
            <Status result={detail}>
              <dl className="admin-record-summary">
                <div className="admin-record-details">
                  <dt>Role</dt>
                  <dd>{str(current.role)}</dd>
                </div>
                <div className="admin-record-details">
                  <dt>Status</dt>
                  <dd>
                    <RecordStatus value={current.status} />
                  </dd>
                </div>
                <div className="admin-record-details">
                  <dt>Access expires</dt>
                  <dd>
                    {current.roleUntil
                      ? when(current.roleUntil)
                      : 'No expiry set'}
                  </dd>
                </div>
              </dl>
              <h3>Staff record</h3>
              <dl className="admin-metrics admin-record-details">
                {typeof current.name === 'string' && (
                  <div>
                    <dt>Name</dt>
                    <dd>{current.name}</dd>
                  </div>
                )}
                {typeof current.email === 'string' && (
                  <div>
                    <dt>Email</dt>
                    <dd className="admin-reference">{current.email}</dd>
                  </div>
                )}
                {typeof current.lastSignInAt === 'string' && (
                  <div>
                    <dt>Last sign-in</dt>
                    <dd>{when(current.lastSignInAt)}</dd>
                  </div>
                )}
                <div>
                  <dt>Staff ID</dt>
                  <dd className="admin-reference">{selected}</dd>
                </div>
                <div>
                  <dt>Department</dt>
                  <dd className="admin-reference">
                    {str(current.department) || 'None assigned'}
                  </dd>
                </div>
                <div>
                  <dt>Enrolled</dt>
                  <dd>
                    {current.enrolledAt
                      ? when(current.enrolledAt)
                      : 'Not yet enrolled'}
                  </dd>
                </div>
              </dl>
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
                      onSubmit={() =>
                        command('staff.disable', { id: selected })
                      }
                      onDone={refresh}
                    >
                      <p>
                        Disable this staff account and revoke its active
                        sessions and grants?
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
                              .filter(
                                (row) => row.publishedAt && !row.retiredAt,
                              )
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
                responsive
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
                responsive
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
                          onSubmit={() =>
                            command('grant.revoke', { id: row.id })
                          }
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
                responsive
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
      </StaffWorkspacePanel>
      <StaffWorkspacePanel
        tabsId={tabsId}
        view="Permissions"
        active={tab === 'Permissions'}
      >
        {tab === 'Permissions' && (
          <div className="admin-surface admin-directory">
            <h2 className="admin-card-title">Permission catalog</h2>
            <Status result={catalog}>
              <Table
                responsive
                data={items(catalog?.rows)}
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
      </StaffWorkspacePanel>
    </>
  );
}

const invitationViews = ['History', 'Applications', 'Capacity'] as const;
type InvitationView = (typeof invitationViews)[number];

export function StaffInvitations({
  founder,
  title,
  description,
}: {
  founder: boolean;
  title: string;
  description: string;
}) {
  const [view, setView] = useState<InvitationView>('History');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [invitation, setInvitation] = useState('');
  const [invitationEmail, setInvitationEmail] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const tabsId = useId();
  const createAction = useRef<HTMLDivElement>(null);
  const list = useAdmin('invitation.list', { offset }, revision);
  const rows = items(list?.rows);
  const refresh = () => setRevision((value) => value + 1);

  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitation);
      setCopyMessage('Invitation code copied.');
    } catch {
      setCopyMessage('Select the code to copy it.');
    }
  }

  const history = (
    <div className="admin-surface admin-directory">
      <h2 className="admin-card-title">Invitation history</h2>
      {invitationEmail && (
        <p role="status">
          Application selected. Open Create invitation to assign a role.
        </p>
      )}
      {invitation && (
        <section
          className="admin-invitation-code"
          aria-labelledby={tabsId + '-code'}
        >
          <div className="admin-card-heading">
            <h3 id={tabsId + '-code'}>Invitation code</h3>
            <Button variant="secondary" onClick={() => void copyInvitation()}>
              Copy code
            </Button>
          </div>
          <code>{invitation}</code>
          <p role="status">
            {copyMessage ||
              'Share this code privately with the intended recipient.'}
          </p>
        </section>
      )}
      <Status result={list}>
        <Table
          responsive
          data={rows.slice(0, pageSize)}
          empty="No invitations in this scope."
          columns={[
            {
              label: 'Role',
              cell: (row) => (
                <span className="invitation-role">{str(row.role)}</span>
              ),
            },
            {
              label: 'Status',
              cell: (row) => <RecordStatus value={row.status} />,
            },
            {
              label: 'Scope',
              cell: (row) =>
                row.department ? (
                  <span className="admin-reference">{str(row.department)}</span>
                ) : (
                  'Global'
                ),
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
        {(offset > 0 || rows.length > pageSize) && (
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
        )}
      </Status>
    </div>
  );

  return (
    <>
      <StaffWorkspaceHeader
        title={title}
        description={description}
        tabsId={tabsId}
        views={founder ? invitationViews : ['History']}
        tab={view}
        onSelect={setView}
        action={
          list?.canInvite === true && (
            <div ref={createAction}>
              <Confirm
                title="Create invitation"
                variant="primary"
                onSubmit={(form) => staffRequest('invite', values(form))}
                onDone={(result) => {
                  setInvitation(str(result.invitation));
                  setCopyMessage('');
                  setInvitationEmail('');
                  setView('History');
                  refresh();
                }}
              >
                <div className="invitation-form-fields">
                  <label className="invitation-form-wide">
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
                  <label className="invitation-form-wide">
                    Department reference
                    <TextInput name="department" />
                  </label>
                </div>
              </Confirm>
            </div>
          )
        }
      />
      {founder ? (
        <>
          <StaffWorkspacePanel
            tabsId={tabsId}
            view="History"
            active={view === 'History'}
          >
            {view === 'History' && history}
          </StaffWorkspacePanel>
          <StaffWorkspacePanel
            tabsId={tabsId}
            view="Applications"
            active={view === 'Applications'}
          >
            {view === 'Applications' && (
              <StaffApplications
                revision={revision}
                onSelect={(email) => {
                  setInvitationEmail(email);
                  setView('History');
                  createAction.current?.querySelector('button')?.focus();
                }}
              />
            )}
          </StaffWorkspacePanel>
          <StaffWorkspacePanel
            tabsId={tabsId}
            view="Capacity"
            active={view === 'Capacity'}
          >
            {view === 'Capacity' && <StaffCapacitySettings />}
          </StaffWorkspacePanel>
        </>
      ) : (
        history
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
    <section
      className="admin-surface admin-directory"
      aria-label="Staff applications"
    >
      <h2 className="admin-card-title">Staff applications</h2>
      <Status result={result}>
        <Table
          responsive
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
        {(offset > 0 || rows.length > pageSize) && (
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
        )}
      </Status>
    </section>
  );
}
