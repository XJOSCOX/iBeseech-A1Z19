'use client';

import { OnboardingLocationDefault } from './location';

import { ChevronDown, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { Status as Badge } from '@/components/ui/surfaces';
import {
  WorkspaceTabs,
  WorkspaceTabPanel,
  workspaceTabId,
} from '@/components/ui/workspace-tabs';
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
const biographyFields = new Set([
  'biography',
  'prompt1',
  'prompt2',
  'prompt3',
  'prompt4',
  'prompt5',
]);
const questionViews = ['About', 'Biography'] as const;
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

const mediaGroups = [
  {
    title: 'Profile media counts',
    fields: ['minPhotos', 'maxPhotos', 'minVideos', 'maxVideos', 'maxItems'],
  },
  {
    title: 'Upload sizes and compression',
    fields: [
      'photoOriginalMax',
      'videoOriginalMax',
      'photoTargetMin',
      'photoTargetMax',
      'videoTargetMin',
      'videoTargetMax',
    ],
    compression: true,
  },
  {
    title: 'Dimensions and duration',
    fields: [
      'photoMaxSide',
      'photoShortSide',
      'videoMaxSide',
      'videoShortSide',
      'minDurationMs',
      'maxDurationMs',
    ],
  },
] as const satisfies readonly {
  title: string;
  fields: readonly (keyof typeof mediaControls)[];
  compression?: boolean;
}[];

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
  disabled,
}: {
  field: Field;
  original: Field;
  index: number;
  count: number;
  update: (field: Field) => void;
  reorder: (direction: number) => void;
  disabled: boolean;
}) {
  const name = label(field.key);
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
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
    <div className="onboarding-field">
      <div className="onboarding-question-row">
        <span className="onboarding-question-name">{name}</span>
        <Select
          aria-label={name + ' requirement'}
          value={status}
          disabled={disabled || mandatory.has(field.key)}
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
        <Button
          variant="secondary"
          className="onboarding-question-disclosure"
          aria-label={name + ' settings'}
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
      </div>
      <fieldset
        id={panelId}
        hidden={!expanded}
        className="onboarding-editor onboarding-field-content"
        disabled={disabled}
      >
        <legend className="sr-only">{name} settings</legend>
        <div className="settings-row">
          <span>Question order</span>
          <Ordering title={name} index={index} count={count} onMove={reorder} />
        </div>
        <div className="onboarding-setting-list">
          <label className="settings-row">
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
            <label className="settings-row">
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
              <label className="settings-row">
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
              <label className="settings-row">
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
              <label className="settings-row">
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
      </fieldset>
    </div>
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
    <label key={key} className="settings-row">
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

const onboardingViews = [
  'About',
  'Preferences',
  'Biography',
  'Photos and video',
  'Review and publish',
  'History',
] as const;
type OnboardingView = (typeof onboardingViews)[number];

function Workspace({
  state,
  reload,
  supportsMfaRenewal,
  view,
  setView,
}: {
  state: State;
  reload: () => void;
  supportsMfaRenewal: boolean;
  view: OnboardingView;
  setView: (view: OnboardingView) => void;
}) {
  const tabsId = useId();
  const [query, setQuery] = useState('');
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
  const editorDisabled = busy || !state.canEdit;
  const questions = settings.fields.filter(
    (field) => !preferenceFields.has(field.key),
  );
  const sections = {
    About: questions.filter((field) => !biographyFields.has(field.key)),
    Biography: questions.filter((field) => biographyFields.has(field.key)),
  };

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
      <div className="card onboarding-version">
        <div className="onboarding-version-heading">
          <div>
            <div className="onboarding-version-title">
              <h2>Published revision {state.revision}</h2>
              {changed && <Badge tone="warning">Unsaved changes</Badge>}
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
          </div>
          <div className="onboarding-version-actions">
            <Button variant="secondary" disabled={busy} onClick={reload}>
              Reload
            </Button>
            {state.canEdit && (
              <Button
                disabled={busy || (!changed && !!currentDraft)}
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
            )}
          </div>
        </div>
        <div role="status" className="onboarding-feedback">
          {message && <p>{message}</p>}
          {errors.length > 0 && (
            <ul>
              {errors.map((error) => (
                <li key={error}>{error.split('.').map(label).join(' · ')}</li>
              ))}
            </ul>
          )}
        </div>
        <WorkspaceTabs
          label="Onboarding sections"
          tabsId={tabsId}
          views={onboardingViews}
          tab={view}
          onSelect={(next) => {
            setQuery('');
            setView(next);
          }}
        />
      </div>
      {questionViews.map((section) => {
        const fields = sections[section];
        const visible = fields.filter((field) =>
          label(field.key).toLowerCase().includes(query.trim().toLowerCase()),
        );
        return (
          <WorkspaceTabPanel
            key={section}
            tabsId={tabsId}
            view={section}
            active={view === section}
          >
            <section className="admin-surface admin-directory">
              <div className="admin-card-heading">
                <h2 className="admin-card-title">
                  {section === 'About'
                    ? 'About questions'
                    : 'Biography and prompts'}
                </h2>
                <label className="onboarding-question-search">
                  <Search size={16} aria-hidden="true" />
                  <TextInput
                    type="search"
                    aria-label="Search questions"
                    placeholder="Search questions"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              {!visible.length && (
                <p className="admin-state">No questions match this search.</p>
              )}
              {visible.map((field) => {
                const index = fields.indexOf(field);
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
                    count={fields.length}
                    disabled={editorDisabled}
                    update={(value) =>
                      update({
                        ...settings,
                        fields: settings.fields.map((entry) =>
                          entry.key === field.key ? value : entry,
                        ),
                      })
                    }
                    reorder={(direction) => {
                      const neighbor = fields[index + direction];
                      if (!neighbor) return;
                      update({
                        ...settings,
                        fields: settings.fields.map((entry) => {
                          if (entry.key === field.key) return neighbor;
                          if (entry.key === neighbor.key) return field;
                          return entry;
                        }),
                      });
                    }}
                  />
                );
              })}
            </section>
          </WorkspaceTabPanel>
        );
      })}
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="Photos and video"
        active={view === 'Photos and video'}
      >
        <section className="admin-surface admin-directory">
          <h2 className="admin-card-title">Photos and video</h2>
          <fieldset className="onboarding-editor" disabled={editorDisabled}>
            <legend className="sr-only">Profile media policy</legend>
            {mediaGroups.map((group) => (
              <section className="onboarding-media-group" key={group.title}>
                <h3>{group.title}</h3>
                <div className="onboarding-setting-list">
                  <PolicyNumbers
                    labels={Object.fromEntries(
                      group.fields.map((key) => [key, mediaControls[key]]),
                    )}
                    values={settings.media}
                    change={(key, value) =>
                      update({
                        ...settings,
                        media: { ...settings.media, [key]: value },
                      })
                    }
                  />
                  {'compression' in group && (
                    <label className="settings-row">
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
                  )}
                </div>
              </section>
            ))}
          </fieldset>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="Preferences"
        active={view === 'Preferences'}
      >
        <section className="admin-surface admin-directory">
          <h2 className="admin-card-title">Dating radius</h2>
          <fieldset
            className="onboarding-editor onboarding-setting-list"
            disabled={editorDisabled}
          >
            <legend className="sr-only">Dating radius limits</legend>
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
          </fieldset>
        </section>
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="Review and publish"
        active={view === 'Review and publish'}
      >
        <section className="admin-surface admin-directory">
          <div className="admin-card-heading">
            <h2 className="admin-card-title">Preview and publish</h2>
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
          {!review && (
            <p className="admin-state">
              Preview the changes and see which profiles they affect.
            </p>
          )}
          {review && (
            <>
              <h3>
                {restore
                  ? `Restore revision ${restore}`
                  : 'Changes from the published revision'}
              </h3>
              {target.length ? (
                <ul className="onboarding-changes">
                  {target.map((item) => (
                    <li key={item.title} className="admin-record-details">
                      <strong>{item.title}</strong>
                      <dl>
                        <div>
                          <dt>Published</dt>
                          <dd>{item.previous}</dd>
                        </div>
                        <div>
                          <dt>Proposed</dt>
                          <dd>{item.next}</dd>
                        </div>
                      </dl>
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
      </WorkspaceTabPanel>
      <WorkspaceTabPanel
        tabsId={tabsId}
        view="History"
        active={view === 'History'}
      >
        <section className="admin-surface admin-directory">
          <h2 className="admin-card-title">Publication history</h2>
          <Status result={history}>
            <ol className="onboarding-history">
              {versions.map((version) => (
                <li key={version.revision}>
                  <div>
                    <div className="onboarding-version-title">
                      <strong>Revision {version.revision}</strong>
                      {version.revision === state.revision && (
                        <Badge tone="success">Current</Badge>
                      )}
                    </div>
                    <p>{when(version.published_at)}</p>
                    {str(version.reason) && <p>{str(version.reason)}</p>}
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
                        setView('Review and publish');
                        document
                          .getElementById(
                            workspaceTabId(tabsId, 'Review and publish'),
                          )
                          ?.focus();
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
                <Button
                  variant="secondary"
                  onClick={() => setBefore(undefined)}
                >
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
      </WorkspaceTabPanel>
    </div>
  );
}

export function OnboardingAdministration({
  supportsMfaRenewal,
  locationAvailable,
}: {
  supportsMfaRenewal: boolean;
  locationAvailable: boolean;
}) {
  const [generation, setGeneration] = useState(0);
  const [view, setView] = useState<OnboardingView>('About');
  const result = useAdmin('onboarding.state', {}, generation);
  const state = result as unknown as State | undefined;
  return (
    <Status result={result}>
      {locationAvailable && state?.published && <OnboardingLocationDefault />}
      {state?.published && (
        <Workspace
          key={generation}
          state={state}
          supportsMfaRenewal={supportsMfaRenewal}
          view={view}
          setView={setView}
          reload={() => setGeneration((n) => n + 1)}
        />
      )}
    </Status>
  );
}
