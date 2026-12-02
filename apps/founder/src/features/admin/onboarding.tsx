'use client';

import { useState } from 'react';
import { Button, Checkbox, Select, TextInput } from '@/components/ui/controls';
import {
  command,
  items,
  obj,
  type Row,
  Status,
  str,
  useAdmin,
  when,
  words,
} from './shared';

interface Field {
  key: string;
  enabled: boolean;
  required: boolean;
  max: number;
  options?: string[];
  multiple?: boolean;
  minSelections?: number;
  maxSelections?: number;
}

interface Settings {
  fields: Field[];
  media: Record<string, string | number | string[]>;
  dating: Record<string, string | number | string[]>;
}

interface Draft {
  id: string;
  generation: number;
  base_revision: number;
  settings: Settings;
}

interface State {
  revision: number;
  published: Settings;
  supported: Settings;
  draft?: unknown;
  canEdit: boolean;
  canPublish: boolean;
}

function savedDraft(value: unknown): Draft | null {
  const draft = obj(value);
  const settings = obj(draft.settings);
  // Build 7 serializes an empty PostgreSQL row as an object with null fields.
  if (
    typeof draft.id !== 'string' ||
    !draft.id ||
    typeof draft.generation !== 'number' ||
    typeof draft.base_revision !== 'number' ||
    !Array.isArray(settings.fields) ||
    !settings.media ||
    !settings.dating
  )
    return null;
  return {
    id: draft.id,
    generation: draft.generation,
    base_revision: draft.base_revision,
    settings: draft.settings as Settings,
  };
}

const mandatory = new Set([
  'firstName',
  'birthDate',
  'sex',
  'datingPreference',
  'relationshipIntentions',
]);
const fixedText = new Set(['birthDate', 'height']);
const fixedChoices = new Set(['sex', 'datingPreference']);
const singleChoice = new Set([
  'sex',
  'datingPreference',
  'educationLevel',
  'relationshipStructure',
]);
const preferenceFields = new Set(['preferredAgeRange', 'preferredDistance']);

const mediaControls = {
  minPhotos: 'Minimum photos',
  maxPhotos: 'Maximum photos',
  minVideos: 'Minimum videos',
  maxVideos: 'Maximum videos',
  maxItems: 'Combined item limit',
  photoOriginalMax: 'Photo upload limit (bytes)',
  videoOriginalMax: 'Video upload limit (bytes)',
  photoTargetMin: 'Photo target minimum (bytes)',
  photoTargetMax: 'Photo target maximum (bytes)',
  videoTargetMin: 'Video target minimum (bytes)',
  videoTargetMax: 'Video target maximum (bytes)',
  photoMaxSide: 'Photo longest side (px)',
  photoShortSide: 'Photo shortest side (px)',
  videoMaxSide: 'Video longest side (px)',
  videoShortSide: 'Video shortest side (px)',
  minDurationMs: 'Minimum video duration (ms)',
  maxDurationMs: 'Maximum video duration (ms)',
};

const radiusControls = {
  minMiles: 'Minimum (mi)',
  maxMiles: 'Maximum (mi)',
  defaultMiles: 'Default (mi)',
  stepMiles: 'Adjustment step (mi)',
};

const label = (key: string) => {
  const spaced = key
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

function choiceLabel(key: string) {
  return key.startsWith('lang_')
    ? (new Intl.DisplayNames('en', { type: 'language' }).of(key.slice(5)) ??
        key)
    : label(key);
}

function move<T>(values: readonly T[], index: number, direction: number) {
  const ordered = [...values];
  const item = ordered[index];
  if (item === undefined) return ordered;
  ordered.splice(index, 1);
  ordered.splice(index + direction, 0, item);
  return ordered;
}

function Ordering({
  title,
  index,
  count,
  onMove,
}: {
  title: string;
  index: number;
  count: number;
  onMove: (direction: number) => void;
}) {
  return (
    <div className="admin-actions">
      <Button
        variant="secondary"
        disabled={index === 0}
        aria-label={title + ' up'}
        onClick={() => onMove(-1)}
      >
        Up
      </Button>
      <Button
        variant="secondary"
        disabled={index === count - 1}
        aria-label={title + ' down'}
        onClick={() => onMove(1)}
      >
        Down
      </Button>
    </div>
  );
}

function FieldEditor({
  field,
  original,
  index,
  count,
  update,
  reorder,
}: {
  field: Field;
  original: Field;
  index: number;
  count: number;
  update: (field: Field) => void;
  reorder: (direction: number) => void;
}) {
  const name = label(field.key);
  const options = field.options ?? [];
  const available = (original.options ?? []).filter(
    (choice) => !options.includes(choice),
  );
  const status = !field.enabled
    ? 'disabled'
    : field.required
      ? 'required'
      : 'optional';
  function setMultiple(multiple: boolean) {
    const next = { ...field, multiple };
    delete next.minSelections;
    delete next.maxSelections;
    update(next);
  }
  function setLimit(key: 'minSelections' | 'maxSelections', value: number) {
    update({
      ...field,
      minSelections: field.minSelections ?? 1,
      maxSelections: field.maxSelections ?? options.length,
      [key]: value,
    });
  }
  function setChoices(choices: string[]) {
    const next = { ...field, options: choices };
    if (next.maxSelections !== undefined)
      next.maxSelections = Math.min(next.maxSelections, choices.length);
    if (next.minSelections !== undefined)
      next.minSelections = Math.min(next.minSelections, choices.length);
    update(next);
  }
  return (
    <details className="onboarding-field">
      <summary>
        {name} <span>{label(status)}</span>
      </summary>
      <Ordering title={name} index={index} count={count} onMove={reorder} />
      <div className="onboarding-settings-grid">
        <label>
          Requirement
          <Select
            aria-label={name + ' requirement'}
            value={status}
            disabled={mandatory.has(field.key)}
            onChange={(event) =>
              update({
                ...field,
                enabled: event.target.value !== 'disabled',
                required: event.target.value === 'required',
              })
            }
          >
            <option value="required">Required</option>
            <option value="optional">Optional</option>
            <option value="disabled">Disabled</option>
          </Select>
        </label>
        <label>
          Maximum characters
          <TextInput
            type="number"
            min={1}
            max={original.max}
            value={field.max}
            disabled={fixedText.has(field.key)}
            onChange={(event) =>
              update({ ...field, max: Number(event.target.value) })
            }
          />
        </label>
        {field.options && (
          <label>
            Selection type
            <Select
              value={field.multiple ? 'multiple' : 'single'}
              disabled={singleChoice.has(field.key)}
              onChange={(event) =>
                setMultiple(event.target.value === 'multiple')
              }
            >
              <option value="single">Single choice</option>
              <option value="multiple">Multiple choices</option>
            </Select>
          </label>
        )}
        {field.multiple && (
          <>
            <label>
              Minimum selections
              <TextInput
                type="number"
                min={1}
                max={options.length}
                value={field.minSelections ?? 1}
                onChange={(event) =>
                  setLimit('minSelections', Number(event.target.value))
                }
              />
            </label>
            <label>
              Maximum selections
              <TextInput
                type="number"
                min={1}
                max={options.length}
                value={field.maxSelections ?? options.length}
                onChange={(event) =>
                  setLimit('maxSelections', Number(event.target.value))
                }
              />
            </label>
          </>
        )}
      </div>
      {field.options && !fixedChoices.has(field.key) && (
        <>
          <h3>Answer choices</h3>
          <ol className="onboarding-choice-list">
            {options.map((choice, choiceIndex) => (
              <li key={choice}>
                <span>{choiceLabel(choice)}</span>
                <Ordering
                  title={choiceLabel(choice)}
                  index={choiceIndex}
                  count={options.length}
                  onMove={(direction) =>
                    setChoices(move(options, choiceIndex, direction))
                  }
                />
                <Button
                  variant="secondary"
                  disabled={options.length === 1}
                  aria-label={'Remove ' + choiceLabel(choice)}
                  onClick={() =>
                    setChoices(options.filter((item) => item !== choice))
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ol>
          {available.length > 0 && (
            <label>
              Add a supported choice
              <Select
                value=""
                onChange={(event) =>
                  setChoices([...options, event.target.value])
                }
              >
                <option value="" disabled>
                  Select a choice
                </option>
                {available.map((choice) => (
                  <option key={choice} value={choice}>
                    {choiceLabel(choice)}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </>
      )}
    </details>
  );
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = obj(a);
  const right = obj(b);
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(
      (key) => Object.hasOwn(right, key) && same(left[key], right[key]),
    )
  );
};

function differences(before: Settings, after: Settings) {
  const changes: { title: string; previous: string; next: string }[] = [];
  const describe = (field: Field, index: number) =>
    [
      !field.enabled ? 'Disabled' : field.required ? 'Required' : 'Optional',
      'Position ' + (index + 1),
      field.max + ' characters',
      ...(field.options
        ? [
            field.multiple
              ? `${field.minSelections ?? 1}–${field.maxSelections ?? field.options.length} choices`
              : 'One choice',
            field.options.map(choiceLabel).join(', '),
          ]
        : []),
    ].join(' · ');
  after.fields.forEach((field, index) => {
    if (preferenceFields.has(field.key)) return;
    const previousIndex = before.fields.findIndex(
      ({ key }) => key === field.key,
    );
    const prior = before.fields[previousIndex];
    if (prior && (index !== previousIndex || !same(prior, field))) {
      changes.push({
        title: label(field.key),
        previous: describe(prior, previousIndex),
        next: describe(field, index),
      });
    }
  });
  const collect = (
    labels: Record<string, string>,
    previous: Settings['media'],
    next: Settings['media'],
  ) => {
    Object.entries(labels).forEach(([key, title]) => {
      if (previous[key] !== next[key])
        changes.push({
          title,
          previous: String(previous[key] ?? '—'),
          next: String(next[key] ?? '—'),
        });
    });
  };
  collect(
    { ...mediaControls, compressionPreset: 'Compression preset' },
    before.media,
    after.media,
  );
  collect(
    Object.fromEntries(
      Object.entries(radiusControls).map(([key, title]) => [
        key,
        'Dating radius · ' + title,
      ]),
    ),
    before.dating,
    after.dating,
  );
  return changes;
}

function PolicyNumbers({
  labels,
  values,
  change,
}: {
  labels: Record<string, string>;
  values: Settings['media'];
  change: (key: string, value: number) => void;
}) {
  return Object.entries(labels).map(([key, title]) => (
    <label key={key}>
      {title}
      <TextInput
        type="number"
        min={0}
        value={typeof values[key] === 'number' ? values[key] : ''}
        onChange={(event) => change(key, Number(event.target.value))}
      />
    </label>
  ));
}

function Workspace({
  state,
  reload,
  supportsMfaRenewal,
}: {
  state: State;
  reload: () => void;
  supportsMfaRenewal: boolean;
}) {
  const [draft, setDraft] = useState(() => savedDraft(state.draft));
  const [settings, setSettings] = useState(draft?.settings ?? state.published);
  const [reason, setReason] = useState('');
  const [transition, setTransition] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [before, setBefore] = useState<number>();
  const [restore, setRestore] = useState<number>();
  const [review, setReview] = useState<{
    settings: Settings;
    cohorts: Record<string, unknown>;
  }>();
  const history = useAdmin(
    'onboarding.history',
    before === undefined ? {} : { before },
    state.revision,
  );
  const versions = items(history?.versions).filter(
    (version): version is Row & { revision: number } =>
      typeof version.revision === 'number',
  );
  const oldestRevision = versions.at(-1)?.revision;
  const changed = !same(settings, draft?.settings ?? state.published);
  const currentDraft = draft?.base_revision === state.revision ? draft : null;
  const target = review ? differences(state.published, review.settings) : [];

  function update(next: Settings) {
    setSettings(next);
    setReview(undefined);
    setRestore(undefined);
    setMessage('');
    setErrors([]);
  }

  async function run(
    action: 'preview' | 'save' | 'publish' | 'rollback',
    input: Record<string, unknown>,
  ) {
    setBusy(true);
    setMessage('');
    setErrors([]);
    try {
      const result = await command('onboarding.' + action, input);
      const issues = words(result.errors);
      setErrors(issues);
      if (!result.ok) {
        setMessage(
          result.error === 'conflict'
            ? 'The published revision or draft changed. Reload to retrieve the current version.'
            : result.error === 'recent_mfa_required'
              ? supportsMfaRenewal
                ? 'Renew MFA before publishing or restoring a revision.'
                : 'Sign in again with your authenticator before publishing or restoring a revision.'
              : issues.length
                ? 'Check the settings listed below.'
                : 'This action is unavailable. Check your staff session and MFA.',
        );
        return;
      }
      if (action === 'preview') {
        if (!issues.length && result.settings)
          setReview({
            settings: result.settings as Settings,
            cohorts: obj(result.cohorts),
          });
      } else if (action === 'save') {
        const saved = savedDraft(result.draft);
        if (!saved) {
          setMessage(
            'The saved draft could not be confirmed. Reload to check the current version.',
          );
          return;
        }
        setDraft(saved);
        setReview(undefined);
        setRestore(undefined);
        setMessage('Draft saved.');
      } else {
        reload();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="onboarding-admin">
      <section className="admin-surface admin-directory">
        <div className="admin-card-heading">
          <h2 className="admin-card-title">
            Published revision {state.revision}
          </h2>
          <Button variant="secondary" disabled={busy} onClick={reload}>
            Reload
          </Button>
        </div>
        <p>
          {draft
            ? `Draft ${draft.generation} is based on revision ${draft.base_revision}.`
            : 'No saved draft'}
        </p>
        {draft && !currentDraft && (
          <p>
            Review and save this draft against the latest published revision
            before publishing.
          </p>
        )}
      </section>
      <nav
        className="onboarding-section-links"
        aria-label="Onboarding sections"
      >
        <a href="#onboarding-questions">Questions</a>
        <a href="#onboarding-media">Photos and video</a>
        <a href="#onboarding-radius">Dating radius</a>
        <a href="#onboarding-publish">Preview and publish</a>
        <a href="#onboarding-history">Publication history</a>
      </nav>
      <fieldset className="onboarding-editor" disabled={busy || !state.canEdit}>
        <legend className="sr-only">Onboarding configuration draft</legend>
        <section className="admin-surface admin-directory">
          <h2
            id="onboarding-questions"
            className="admin-card-title"
            tabIndex={-1}
          >
            Questions and prompts
          </h2>
          {settings.fields.map((field, index) => {
            if (preferenceFields.has(field.key)) return null;
            const original = state.supported.fields.find(
              ({ key }) => key === field.key,
            );
            if (!original) return null;
            return (
              <FieldEditor
                key={field.key}
                field={field}
                original={original}
                index={index}
                count={
                  settings.fields.filter(
                    ({ key }) => !preferenceFields.has(key),
                  ).length
                }
                update={(value) =>
                  update({
                    ...settings,
                    fields: settings.fields.map((entry) =>
                      entry.key === field.key ? value : entry,
                    ),
                  })
                }
                reorder={(direction) =>
                  update({
                    ...settings,
                    fields: move(settings.fields, index, direction),
                  })
                }
              />
            );
          })}
        </section>
        <section className="admin-surface admin-directory">
          <h2 id="onboarding-media" className="admin-card-title" tabIndex={-1}>
            Photos and video
          </h2>
          <div className="onboarding-settings-grid">
            <PolicyNumbers
              labels={mediaControls}
              values={settings.media}
              change={(key, value) =>
                update({
                  ...settings,
                  media: { ...settings.media, [key]: value },
                })
              }
            />
            <label>
              Compression preset
              <Select
                value={settings.media.compressionPreset}
                onChange={(event) =>
                  update({
                    ...settings,
                    media: {
                      ...settings.media,
                      compressionPreset: event.target.value,
                    },
                  })
                }
              >
                <option value="balanced">Balanced</option>
                <option value="compact">Compact</option>
                <option value="detail">Preserve detail</option>
              </Select>
            </label>
          </div>
        </section>
        <section className="admin-surface admin-directory">
          <h2 id="onboarding-radius" className="admin-card-title" tabIndex={-1}>
            Dating radius
          </h2>
          <div className="onboarding-settings-grid">
            <PolicyNumbers
              labels={radiusControls}
              values={settings.dating}
              change={(key, value) =>
                update({
                  ...settings,
                  dating: { ...settings.dating, [key]: value },
                })
              }
            />
          </div>
        </section>
      </fieldset>
      <section className="admin-surface admin-directory">
        <h2 id="onboarding-publish" className="admin-card-title" tabIndex={-1}>
          Preview and publish
        </h2>
        <div className="admin-actions">
          <Button
            variant="secondary"
            disabled={busy || !state.canEdit || (!changed && !!currentDraft)}
            onClick={() =>
              void run('save', {
                revision: state.revision,
                draftId: draft?.id,
                generation: draft?.generation,
                settings,
              })
            }
          >
            Save draft
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setRestore(undefined);
              setReview(undefined);
              void run('preview', { settings });
            }}
          >
            Preview changes
          </Button>
        </div>
        <div role="status">
          {message && <p>{message}</p>}
          {errors.length > 0 && (
            <ul>
              {errors.map((error) => (
                <li key={error}>{error.split('.').map(label).join(' · ')}</li>
              ))}
            </ul>
          )}
        </div>
        {review && (
          <>
            <h3>
              {restore
                ? `Restore revision ${restore}`
                : 'Changes from the published revision'}
            </h3>
            {target.length ? (
              <ul>
                {target.map((item) => (
                  <li key={item.title}>
                    <strong>{item.title}</strong>
                    <p>From {item.previous}</p>
                    <p>To {item.next}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No setting changes.</p>
            )}
            {typeof review.cohorts.incomplete === 'number' &&
              typeof review.cohorts.completed === 'number' && (
                <p>
                  {review.cohorts.incomplete} incomplete and{' '}
                  {review.cohorts.completed} completed profiles.
                </p>
              )}
            <p>
              New members use the next revision. Completed profiles keep their
              completion status and use current settings for future edits.
            </p>
            {state.canPublish && (
              <>
                <div className="onboarding-settings-grid">
                  <label>
                    Reason
                    <TextInput
                      maxLength={200}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <Checkbox
                    checked={transition}
                    onChange={(event) => setTransition(event.target.checked)}
                  >
                    Move incomplete profiles to this revision
                  </Checkbox>
                </div>
                <Button
                  disabled={
                    busy ||
                    !reason.trim() ||
                    (!restore && (changed || !currentDraft))
                  }
                  onClick={() =>
                    void run(restore ? 'rollback' : 'publish', {
                      revision: state.revision,
                      reason,
                      transitionIncomplete: transition,
                      ...(restore
                        ? { restore }
                        : {
                            draftId: currentDraft?.id,
                            generation: currentDraft?.generation,
                          }),
                    })
                  }
                >
                  {restore ? 'Restore revision' : 'Publish draft'}
                </Button>
              </>
            )}
          </>
        )}
      </section>
      <section className="admin-surface admin-directory">
        <h2 id="onboarding-history" className="admin-card-title" tabIndex={-1}>
          Publication history
        </h2>
        <Status result={history}>
          <ol className="onboarding-history">
            {versions.map((version) => (
              <li key={version.revision}>
                <div>
                  <strong>Revision {version.revision}</strong>
                  <p>
                    {when(version.published_at)}
                    {str(version.reason) && ' · ' + str(version.reason)}
                  </p>
                  {typeof version.restored_from === 'number' && (
                    <p>Restored revision {version.restored_from}</p>
                  )}
                </div>
                {state.canPublish && version.revision !== state.revision && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setRestore(version.revision);
                      setReview(undefined);
                      void run('preview', { restore: version.revision });
                    }}
                  >
                    Preview rollback
                  </Button>
                )}
              </li>
            ))}
          </ol>
          <div className="admin-actions">
            {before !== undefined && (
              <Button variant="secondary" onClick={() => setBefore(undefined)}>
                Latest revisions
              </Button>
            )}
            {versions.length === 50 && oldestRevision !== undefined && (
              <Button
                variant="secondary"
                onClick={() => setBefore(oldestRevision)}
              >
                Older revisions
              </Button>
            )}
          </div>
        </Status>
      </section>
    </div>
  );
}

export function OnboardingAdministration({
  supportsMfaRenewal,
}: {
  supportsMfaRenewal: boolean;
}) {
  const [generation, setGeneration] = useState(0);
  const result = useAdmin('onboarding.state', {}, generation);
  const state = result as unknown as State | undefined;
  return (
    <Status result={result}>
      {state?.published && (
        <Workspace
          key={generation}
          state={state}
          supportsMfaRenewal={supportsMfaRenewal}
          reload={() => setGeneration((n) => n + 1)}
        />
      )}
    </Status>
  );
}
