'use client';

import { useState } from 'react';
import { Button, Checkbox, TextInput } from '@/components/ui/controls';
import {
  command,
  items,
  obj,
  str,
  useAdmin,
  when,
  words,
  type Row,
} from './shared';

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code: string) => regions.of(code) ?? code;
const count = (value: unknown) =>
  typeof value === 'number' ? `At least ${value}` : 'Below reporting threshold';

export function MarketAdministration() {
  const [generation, reload] = useState(0);
  const result = useAdmin('market.state', {}, generation);
  const state = obj(result);
  if (!result) return <p role="status">Loading markets…</p>;
  if (!result.ok) return <p role="alert">Market Management is unavailable.</p>;
  return (
    <MarketWorkspace
      key={`${state.environment}:${generation}`}
      state={state}
      refresh={() => reload((value) => value + 1)}
    />
  );
}

function MarketWorkspace({
  state,
  refresh,
}: {
  state: Row;
  refresh: () => void;
}) {
  const draft = obj(state.draft);
  const countries = items(state.countries).sort((a, b) =>
    countryName(str(a.code)).localeCompare(countryName(str(b.code))),
  );
  const published = countries
    .filter((row) => row.active === true)
    .map((row) => str(row.code));
  const [proposed, setProposed] = useState(
    new Set(draft.token ? words(draft.active) : published),
  );
  const [selected, setSelected] = useState(new Set<string>());
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<{
    operation: 'publish' | 'rollback';
    changes: Row[];
    restore?: number;
  }>();
  const [reason, setReason] = useState('');
  const [approval, setApproval] = useState('');
  const [saved, setSaved] = useState(
    draft.token != null && draft.stale !== true,
  );
  const [showHistory, setShowHistory] = useState(false);
  const [before, setBefore] = useState<number>();
  const history = useAdmin(
    showHistory ? 'market.history' : '',
    before === undefined ? {} : { before },
    0,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const common = {
    catalog: state.catalog,
    baseRevision: state.revision,
    token: draft.token ?? null,
  };
  const canEdit = state.canEdit === true && typeof state.catalog === 'string';
  const canPublish =
    state.canPublish === true && typeof state.catalog === 'string';
  const visible = countries.filter((row) => {
    const code = str(row.code);
    return `${countryName(code)} ${code}`
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });

  function toggleSelection(code: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(code);
    else next.delete(code);
    setSelected(next);
  }

  function change(active: boolean) {
    const next = new Set(proposed);
    for (const row of countries) {
      const code = str(row.code);
      if (!selected.has(code)) continue;
      if (!active) next.delete(code);
      else if (row.supported === true) next.add(code);
    }
    setProposed(next);
    setSaved(false);
    setPreview(undefined);
  }

  async function run(action: string, extra: Row = {}) {
    setBusy(true);
    setMessage('');
    try {
      const reply = await command(`market.${action}`, { ...common, ...extra });
      if (!reply.ok) {
        setMessage(
          reply.error === 'conflict'
            ? 'The market catalog, published revision or draft changed. Reload the workspace.'
            : reply.error === 'recent_mfa_required'
              ? 'Renew MFA to publish or roll back market authorization.'
              : words(reply.errors).join(' ') ||
                'The market operation was denied.',
        );
        return;
      }
      if (action === 'preview' || action === 'rollbackPreview') {
        setPreview({
          operation: action === 'preview' ? 'publish' : 'rollback',
          changes: items(reply.changes),
          restore:
            typeof extra.restore === 'number' ? extra.restore : undefined,
        });
      } else {
        refresh();
      }
    } catch {
      setMessage('Market Management could not be reached. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="admin-surface" aria-label="Country market catalog">
        <h2>
          {str(state.environment)} · revision {String(state.revision)}
        </h2>
        <p>
          Member counts are grouped by confirmed Home country and rounded down
          to a multiple of five. Counts below five are withheld.
        </p>
        {draft.stale === true && (
          <p role="status">
            The saved draft is stale. Start from the published markets before
            saving again.
          </p>
        )}
        <label>
          Search countries and territories
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {canEdit && (
          <p>
            <Button
              disabled={busy || !visible.length}
              onClick={() =>
                setSelected(
                  new Set([
                    ...selected,
                    ...visible.map((row) => str(row.code)),
                  ]),
                )
              }
            >
              Select all shown
            </Button>{' '}
            <Button
              disabled={busy || !selected.size}
              onClick={() => setSelected(new Set())}
            >
              Clear selection
            </Button>{' '}
            <Button
              disabled={busy || !selected.size}
              onClick={() => change(true)}
            >
              Activate selected
            </Button>{' '}
            <Button
              disabled={busy || !selected.size}
              onClick={() => change(false)}
            >
              Deactivate selected
            </Button>
          </p>
        )}
        <div className="table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                {canEdit && <th scope="col">Select</th>}
                <th scope="col">Country or territory</th>
                <th scope="col">Published</th>
                <th scope="col">Draft</th>
                <th scope="col">Confirmed Home</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const code = str(row.code);
                const name = countryName(code);
                return (
                  <tr key={code}>
                    {canEdit && (
                      <td>
                        <Checkbox
                          aria-label={`Select ${name}`}
                          checked={selected.has(code)}
                          disabled={busy}
                          onChange={(event) =>
                            toggleSelection(code, event.target.checked)
                          }
                        >
                          <span className="sr-only">Select {name}</span>
                        </Checkbox>
                      </td>
                    )}
                    <th scope="row">
                      {name} ({code})
                      {row.supported === false && ' · outside current catalog'}
                    </th>
                    <td>{row.active === true ? 'Active' : 'Inactive'}</td>
                    <td>{proposed.has(code) ? 'Active' : 'Inactive'}</td>
                    <td>{count(row.homeMembersFloor)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!visible.length && <p>No countries or territories match.</p>}
        {canEdit && (
          <p>
            <Button
              disabled={busy}
              onClick={() => {
                setProposed(new Set(published));
                setSaved(false);
                setPreview(undefined);
              }}
            >
              Reset edits
            </Button>{' '}
            <Button
              disabled={busy}
              onClick={() => void run('preview', { active: [...proposed] })}
            >
              Preview changes
            </Button>{' '}
            <Button
              disabled={busy}
              onClick={() => void run('save', { active: [...proposed] })}
            >
              Save draft
            </Button>
          </p>
        )}
      </section>
      {showHistory && (
        <section
          className="admin-surface"
          aria-label="Market publication history"
        >
          <h2>Publication history</h2>
          {!history ? (
            <p role="status">Loading publication history…</p>
          ) : !history.ok ? (
            <p role="alert">Publication history is unavailable.</p>
          ) : (
            <ul>
              {items(history.versions).map((row) => (
                <li key={String(row.revision)}>
                  Revision {String(row.revision)} · {str(row.action)} ·{' '}
                  {when(row.recorded_at)}{' '}
                  {canPublish &&
                    typeof row.revision === 'number' &&
                    row.revision !== state.revision && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run('rollbackPreview', { restore: row.revision })
                        }
                      >
                        Preview rollback to revision {row.revision}
                      </Button>
                    )}
                </li>
              ))}
            </ul>
          )}
          {before !== undefined && (
            <Button onClick={() => setBefore(undefined)}>
              Newest revisions
            </Button>
          )}{' '}
          {items(history?.versions).length === 30 && (
            <Button
              onClick={() => {
                const oldest = items(history?.versions).at(-1)?.revision;
                if (typeof oldest === 'number') setBefore(oldest);
              }}
            >
              Older revisions
            </Button>
          )}
        </section>
      )}
      <p>
        <Button onClick={() => setShowHistory(!showHistory)}>
          {showHistory
            ? 'Hide publication history'
            : 'Show publication history'}
        </Button>{' '}
        <Button disabled={busy} onClick={refresh}>
          Reload markets
        </Button>
      </p>
      {preview && (
        <section className="admin-surface" aria-label="Market impact preview">
          <h2>
            {preview.operation === 'publish'
              ? 'Publication preview'
              : 'Rollback preview'}
          </h2>
          <ul>
            {preview.changes.map((row) => (
              <li key={str(row.code)}>
                {countryName(str(row.code))} ·{' '}
                {row.willActivate === true ? 'Activate' : 'Deactivate'} ·{' '}
                {count(row.homeMembersFloor)}
              </li>
            ))}
          </ul>
          {canPublish && (preview.operation === 'rollback' || saved) && (
            <>
              <p>
                <label>
                  Owner approval reference{' '}
                  <TextInput
                    value={approval}
                    maxLength={200}
                    onChange={(event) => setApproval(event.target.value)}
                  />
                </label>
              </p>
              <p>
                <label>
                  Reason{' '}
                  <TextInput
                    value={reason}
                    maxLength={200}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              </p>
              <Button
                disabled={busy || !approval.trim() || !reason.trim()}
                onClick={() => {
                  const evidence = { approval, reason };
                  void run(
                    preview.operation,
                    preview.operation === 'rollback'
                      ? { ...evidence, restore: preview.restore }
                      : evidence,
                  );
                }}
              >
                {preview.operation === 'publish'
                  ? 'Publish market changes'
                  : 'Publish rollback'}
              </Button>
            </>
          )}
        </section>
      )}
      {message && <p role="alert">{message}</p>}
    </>
  );
}
