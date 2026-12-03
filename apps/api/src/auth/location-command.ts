import { ApplicationError } from '../common/errors/application-error.js';
import { isRecord, uuidPattern } from './provider-contract.js';

const fields = {
  challenge: ['precision', 'renew'],
  challengeObservation: ['precision', 'renew', 'intent'],
  submit: ['challenge', 'fixAgeMs', 'accuracyMetres'],
  submitObservation: ['challenge', 'fixAgeMs', 'accuracyMetres'],
  downgrade: [],
  cancel: [],
  clear: ['reason'],
  confirmHome: ['choiceRevision', 'currentRevision', 'tripRevision'],
  relocateHome: ['choiceRevision', 'currentRevision', 'tripRevision'],
  deferHome: ['choiceRevision'],
  clearHome: ['choiceRevision', 'tripRevision'],
  setMode: ['choiceRevision', 'mode'],
  chooseTrip: ['choiceRevision', 'currentRevision', 'tripRevision', 'mode'],
  setRemoteSlot: ['choiceRevision', 'currentRevision', 'slot'],
  clearRemoteSlot: ['choiceRevision'],
} as const;

type LocationAction = keyof typeof fields;
export interface LocationCommand {
  readonly action: LocationAction | 'state' | 'export';
  readonly operationId: string | null;
  readonly payload: string;
}

function integerIn(value: unknown, start: number, end: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= start &&
    value <= end
  );
}

function invalid(): never {
  throw new ApplicationError('INVALID_REQUEST');
}

export function parseLocationCommand(body: unknown): LocationCommand {
  if (!isRecord(body) || Object.keys(body).length !== 3) invalid();
  const { action, operationId, value } = body;
  if (
    typeof action !== 'string' ||
    !Object.hasOwn(fields, action) ||
    typeof operationId !== 'string' ||
    !uuidPattern.test(operationId) ||
    !isRecord(value)
  )
    invalid();

  const command = action as LocationAction;
  const expected: string[] = [...fields[command]];
  if (command === 'submit' || command === 'submitObservation') {
    const precise =
      Object.hasOwn(value, 'latitudeE5') || Object.hasOwn(value, 'longitudeE5');
    if (precise) {
      expected.push('latitudeE5', 'longitudeE5');
      if (
        !integerIn(value.latitudeE5, -9000000, 8999999) ||
        !integerIn(value.longitudeE5, -18000000, 17999999) ||
        (command === 'submitObservation' &&
          (Math.abs((value.latitudeE5 as number) % 100) !== 50 ||
            Math.abs((value.longitudeE5 as number) % 100) !== 50))
      )
        invalid();
    } else {
      expected.push('latitudeCell', 'longitudeCell');
      if (
        !integerIn(value.latitudeCell, -4500, 4499) ||
        !integerIn(value.longitudeCell, -9000, 8999)
      )
        invalid();
    }
    if (
      typeof value.challenge !== 'string' ||
      !uuidPattern.test(value.challenge) ||
      !integerIn(value.fixAgeMs, 0, 89999) ||
      typeof value.accuracyMetres !== 'number' ||
      !Number.isFinite(value.accuracyMetres) ||
      value.accuracyMetres < 0 ||
      value.accuracyMetres > (precise ? 100 : 20000000)
    )
      invalid();
  }
  if (
    Object.keys(value).length !== expected.length ||
    expected.some((key) => !Object.hasOwn(value, key))
  )
    invalid();

  for (const key of expected.filter((key) => key.endsWith('Revision'))) {
    if (!integerIn(value[key], 0, Number.MAX_SAFE_INTEGER)) invalid();
  }
  if (
    (command === 'challenge' || command === 'challengeObservation') &&
    ((value.precision !== 'precise' && value.precision !== 'approximate') ||
      typeof value.renew !== 'boolean')
  )
    invalid();
  if (
    command === 'challengeObservation' &&
    value.intent !== 'automatic' &&
    value.intent !== 'manual'
  )
    invalid();
  if (
    command === 'clear' &&
    value.reason !== 'permission' &&
    value.reason !== 'member_clear'
  )
    invalid();
  if (
    (command === 'setMode' || command === 'chooseTrip') &&
    value.mode !== 'current' &&
    value.mode !== 'home' &&
    !(command === 'setMode' && value.mode === 'ask')
  )
    invalid();
  if (command === 'setRemoteSlot' && !integerIn(value.slot, 1, 10)) invalid();

  return { action: command, operationId, payload: JSON.stringify(value) };
}
