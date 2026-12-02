'use client';

import { useState } from 'react';
import { Button, TextInput } from '@/components/ui/controls';
import type { StaffResponse } from '@/features/access/client';
import {
  command,
  Confirm,
  ListView,
  RecordStatus,
  str,
  useAdmin,
  useList,
  values,
  when,
} from './shared';

export function AuditAdministration() {
  const state = useList();
  const [verification, setVerification] = useState<StaffResponse>();
  const result = useAdmin(
    'audit.list',
    { query: state.query, status: state.status, offset: state.offset },
    0,
  );
  return (
    <>
      {(result?.canVerify === true || verification) && (
        <section
          className="admin-surface admin-directory"
          aria-labelledby="audit-integrity"
        >
          <h2 id="audit-integrity" className="admin-card-title">
            Audit integrity
          </h2>
          {result?.canVerify === true && (
            <div className="admin-actions">
              <Button
                variant="secondary"
                onClick={() =>
                  void command('audit.verify').then(setVerification)
                }
              >
                Verify audit integrity
              </Button>
              <Confirm
                title="Verify against saved checkpoint"
                onDone={setVerification}
                onSubmit={(form) => command('audit.verify', values(form))}
              >
                <label>
                  Checkpoint event ID
                  <TextInput name="checkpointId" required pattern="[0-9]+" />
                </label>
                <label>
                  Checkpoint SHA-256
                  <TextInput
                    name="checkpointHash"
                    required
                    pattern="[a-f0-9]{64}"
                  />
                </label>
              </Confirm>
            </div>
          )}
          {verification && (
            <div className="admin-record-details" role="status">
              <p>
                {verification.ok && verification.verified
                  ? 'Audit chain verified.'
                  : 'Audit integrity could not be verified.'}
              </p>
              {verification.checkpointId !== null &&
                verification.checkpointId !== undefined && (
                  <p className="admin-reference">
                    Checkpoint {str(verification.checkpointId)} ·{' '}
                    {str(verification.checkpointHash)}
                  </p>
                )}
            </div>
          )}
        </section>
      )}
      <ListView
        heading="Audit events"
        result={result}
        label="Action, actor ID, or target ID"
        state={state}
        statuses={['applied', 'denied', 'verified', 'redeemed', 'pending-mfa']}
        empty="No audit events match these filters."
        columns={[
          { label: 'When', cell: (row) => when(row.at) },
          { label: 'Actor', cell: (row) => str(row.actor) || 'System' },
          { label: 'Action', cell: (row) => str(row.action) },
          { label: 'Target', cell: (row) => str(row.target) || '—' },
          {
            label: 'Outcome',
            cell: (row) => <RecordStatus value={row.outcome} />,
          },
          {
            label: 'Changes',
            cell: (row) =>
              row.before || row.after ? (
                <details>
                  <summary>Before and after</summary>
                  <pre>
                    {JSON.stringify(
                      { before: row.before, after: row.after },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </>
  );
}
