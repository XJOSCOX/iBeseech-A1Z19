'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Button, Select, TextInput } from '@/components/ui/controls';
import { Modal } from '@/components/ui/overlays';
import { Status as Badge } from '@/components/ui/surfaces';
import {
  staffMfaRenewed,
  staffRequest,
  type StaffResponse,
} from '@/features/access/client';

export type Row = Record<string, unknown>;
export const pageSize = 20;
export const str = (value: unknown) => (typeof value === 'string' ? value : '');
export const when = (value: unknown) =>
  typeof value === 'string' ? new Date(value).toLocaleString() : '—';
export const items = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter(
        (item): item is Row =>
          !!item && typeof item === 'object' && !Array.isArray(item),
      )
    : [];
export const words = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
export const obj = (value: unknown): Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Row)
    : {};

export function command(operation: string, input: Row = {}) {
  return staffRequest('admin', { operation, input });
}

export function useAdmin(operation: string, input: Row, revision: number) {
  const request = JSON.stringify(input);
  const [result, setResult] = useState<{
    request: string;
    operation: string;
    revision: number;
    result: StaffResponse;
  }>();
  useEffect(() => {
    if (!operation) return;
    let current = true;
    let attempt = 0;
    function load() {
      const sequence = ++attempt;
      void command(operation, JSON.parse(request) as Row).then((result) => {
        if (current && sequence === attempt)
          setResult({ request, operation, revision, result });
      });
    }
    load();
    window.addEventListener(staffMfaRenewed, load);
    return () => {
      current = false;
      window.removeEventListener(staffMfaRenewed, load);
    };
  }, [operation, request, revision]);
  return result?.request === request &&
    result.operation === operation &&
    result.revision === revision
    ? result.result
    : undefined;
}

export function useList() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  return {
    query,
    status,
    offset,
    setOffset,
    search(query: string, status: string) {
      setQuery(query);
      setStatus(status);
      setOffset(0);
    },
  };
}

export function Filters({
  label,
  statuses = [],
  onSearch,
  query = '',
  status = '',
}: {
  label: string;
  statuses?: string[];
  onSearch: (query: string, status: string) => void;
  query?: string;
  status?: string;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSearch(str(data.get('query')), str(data.get('status')));
  }
  return (
    <form
      className={
        statuses.length ? 'admin-tools' : 'admin-tools admin-search-only'
      }
      onSubmit={submit}
    >
      <label>
        {label}
        <TextInput name="query" maxLength={120} defaultValue={query} />
      </label>
      {statuses.length > 0 && (
        <label>
          Status
          <Select name="status" defaultValue={status}>
            <option value="">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
        </label>
      )}
      <Button type="submit" variant="secondary">
        Search
      </Button>
    </form>
  );
}

export function Table({
  data,
  columns,
  empty,
  responsive = false,
}: {
  data: Row[];
  columns: { label: string; cell: (row: Row) => ReactNode }[];
  empty: string;
  responsive?: boolean;
}) {
  if (!data.length) return <p className="admin-state">{empty}</p>;
  return (
    <div
      className={responsive ? 'admin-table admin-record-table' : 'admin-table'}
    >
      <table role={responsive ? 'table' : undefined}>
        <thead role={responsive ? 'rowgroup' : undefined}>
          <tr role={responsive ? 'row' : undefined}>
            {columns.map(({ label }) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role={responsive ? 'rowgroup' : undefined}>
          {data.map((row, index) => (
            <tr
              key={str(row.id) || JSON.stringify(row) + index}
              role={responsive ? 'row' : undefined}
            >
              {columns.map(({ label, cell }) => (
                <td key={label} role={responsive ? 'cell' : undefined}>
                  {responsive ? (
                    <>
                      <span className="admin-record-label" aria-hidden="true">
                        {label}
                      </span>
                      <div className="admin-record-value">{cell(row)}</div>
                    </>
                  ) : (
                    cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ListView({
  result,
  label,
  state,
  statuses,
  columns,
  empty,
  heading,
  action,
  filters,
}: {
  result: StaffResponse | undefined;
  label: string;
  state: ReturnType<typeof useList>;
  statuses?: string[];
  columns: { label: string; cell: (row: Row) => ReactNode }[];
  empty: string;
  heading?: string;
  action?: ReactNode;
  filters?: ReactNode;
}) {
  const rows = items(result?.rows);
  return (
    <div
      className={heading ? 'admin-surface admin-directory' : 'admin-surface'}
    >
      {heading &&
        (action ? (
          <div className="admin-card-heading">
            <h2 className="admin-card-title">{heading}</h2>
            {action}
          </div>
        ) : (
          <h2 className="admin-card-title">{heading}</h2>
        ))}
      {filters ?? (
        <Filters
          label={label}
          statuses={statuses}
          onSearch={state.search}
          query={state.query}
          status={state.status}
        />
      )}
      <Status result={result}>
        <Table
          data={rows.slice(0, pageSize)}
          columns={columns}
          empty={empty}
          responsive={Boolean(heading)}
        />
        {(state.offset > 0 || rows.length > pageSize) && (
          <div className="admin-actions">
            <Button
              variant="secondary"
              disabled={!state.offset}
              onClick={() => state.setOffset(state.offset - pageSize)}
            >
              Previous
            </Button>
            <span>Page {state.offset / pageSize + 1}</span>
            <Button
              variant="secondary"
              disabled={rows.length <= pageSize}
              onClick={() => state.setOffset(state.offset + pageSize)}
            >
              Next
            </Button>
          </div>
        )}
      </Status>
    </div>
  );
}

export function RecordStatus({ value }: { value: unknown }) {
  const status = str(value).toLowerCase();
  const label = status.replaceAll('_', ' ');
  const tone =
    status === 'active' ||
    status === 'published' ||
    status === 'accepted' ||
    status === 'eligible' ||
    status === 'complete'
      ? 'success'
      : status === 'pending' ||
          status === 'approved_draft' ||
          status === 'pending_deletion' ||
          status === 'expired' ||
          status === 'in_progress'
        ? 'warning'
        : status === 'revoked' ||
            status === 'banned' ||
            status === 'disabled' ||
            status === 'suspended'
          ? 'error'
          : 'neutral';
  return (
    <Badge tone={tone}>
      {label ? label.charAt(0).toUpperCase() + label.slice(1) : 'Unavailable'}
    </Badge>
  );
}

export function Status({
  result,
  children,
}: {
  result: StaffResponse | undefined;
  children: ReactNode;
}) {
  if (!result)
    return (
      <p role="status" className="admin-state">
        Loading…
      </p>
    );
  if (!result.ok)
    return (
      <p role="alert" className="admin-state">
        This view is unavailable. Check your permissions or sign in again.
      </p>
    );
  return children;
}

export function Confirm({
  title,
  onSubmit,
  children,
  onDone,
  variant = 'secondary',
}: {
  title: string;
  onSubmit: (data: FormData) => Promise<StaffResponse>;
  children?: ReactNode;
  onDone: (result: StaffResponse) => void;
  variant?: 'primary' | 'secondary';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError(false);
    try {
      const result = await onSubmit(new FormData(form));
      if (result.ok) {
        ref.current?.close();
        form.reset();
        onDone(result);
      } else setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant={variant}
        onClick={() => {
          setError(false);
          ref.current?.showModal();
        }}
      >
        {title}
      </Button>
      <Modal title={title} titleId={id} dialogRef={ref}>
        <form className="admin-form" onSubmit={submit}>
          {children}
          {error && (
            <p role="alert">
              The change was rejected. Check the values, permissions, and recent
              authentication.
            </p>
          )}
          <Button type="submit" disabled={busy}>
            Confirm
          </Button>
        </form>
      </Modal>
    </>
  );
}

export function ScopeFields() {
  return (
    <>
      <label>
        Scope
        <Select name="scope">
          {[
            'global',
            'department',
            'case',
            'region',
            'operation',
            'resource',
          ].map((scope) => (
            <option key={scope}>{scope}</option>
          ))}
        </Select>
      </label>
      <label>
        Scope reference
        <TextInput name="scopeId" placeholder="UUID for a scoped grant" />
      </label>
    </>
  );
}

export function values(form: FormData): Row {
  const data: Row = {};
  for (const key of new Set(form.keys())) {
    const fields = form.getAll(key).map(str).filter(Boolean);
    if (!fields.length) continue;
    if (key === 'capabilities') data[key] = fields;
    else if (key === 'expiresAt')
      data[key] = new Date(fields[0] ?? '').toISOString();
    else data[key] = fields[0];
  }
  return data;
}
