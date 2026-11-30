import { z } from 'zod';
import {
  type ConfigurationAccess,
  type EnvironmentReader,
  parsedUrl,
} from './validation.js';

export const runtimeAuthenticationVariables = [
  'AUTH_SUPABASE_ISSUER',
  'AUTH_SUPABASE_AUDIENCE',
  'AUTH_SUPABASE_SIGNING_ALGORITHMS',
  'AUTH_SUPABASE_ENVIRONMENT_CLAIM',
  'AUTH_SESSION_KEY_VERSION',
  'AUTH_SESSION_DIGEST_KEY',
  'AUTH_SESSION_CUSTODY_KEY',
  'AUTH_SESSION_PREVIOUS_KEYS',
  'AUTH_REGISTRATION_BINDING_KEY',
  'AUTH_TRUSTED_PROXY_CIDRS',
  'AUTH_TRUSTED_INGRESS',
  'AUTH_DEVELOPMENT_SHARED_RATE_LIMIT',
] as const;

const proxyNetworks = z
  .string()
  .max(1024)
  .transform((value) => value.split(','))
  .pipe(z.array(z.string()).min(1).max(16))
  .refine(
    (entries) =>
      new Set(entries).size === entries.length &&
      entries.every((entry) => {
        const [address, prefix, ...extra] = entry.split('/');
        if (
          !address ||
          !prefix ||
          extra.length ||
          !/^[1-9][0-9]{0,2}$/.test(prefix)
        )
          return false;
        return (
          !address.includes('%') &&
          (z.cidrv4().safeParse(entry).success ||
            z.cidrv6().safeParse(entry).success)
        );
      }),
  );

const version = z.string().regex(/^[A-Za-z0-9_-]{1,24}$/);
// A 32-byte unpadded base64url value has two unused low bits in its last digit.
export const runtimeKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/)
  .refine((value) => value !== 'A'.repeat(43));
const key = runtimeKey;
const algorithm = z.enum(['ES256', 'RS256']);
const algorithms = z
  .string()
  .transform((value) => value.split(','))
  .pipe(z.array(algorithm).min(1).max(2))
  .refine((values) => new Set(values).size === values.length);
const priorKeys = z
  .string()
  .max(1024)
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      context.addIssue({ code: 'custom', message: 'Invalid keyring.' });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(z.strictObject({ version, digestKey: key, custodyKey: key }))
      .max(3),
  );

export interface RuntimeTokenPolicy {
  readonly issuer: string;
  readonly audience: string;
  readonly algorithms: readonly ('ES256' | 'RS256')[];
  readonly environmentClaim: string;
}

interface SessionKey {
  readonly version: string;
  readonly digestKey: string;
  readonly custodyKey: string;
}

export interface RuntimeSessionKeyring {
  readonly active: SessionKey;
  readonly previous: readonly SessionKey[];
  readonly bindingKey?: string;
}

export function readRuntimeAuthentication(reader: EnvironmentReader) {
  const optional = { emptyIsMissing: true } as const;
  const issuer = reader.read(
    'AUTH_SUPABASE_ISSUER',
    z
      .string()
      .max(256)
      .refine((value) => {
        const url = parsedUrl(value);
        return (
          !!url &&
          (url.protocol === 'https:' || url.protocol === 'http:') &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          value === url.origin + '/auth/v1'
        );
      }),
    optional,
  );
  const audience = reader.read(
    'AUTH_SUPABASE_AUDIENCE',
    z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/),
    optional,
  );
  const signing = reader.read(
    'AUTH_SUPABASE_SIGNING_ALGORITHMS',
    algorithms,
    optional,
  );
  const environmentClaim = reader.read(
    'AUTH_SUPABASE_ENVIRONMENT_CLAIM',
    z.string().regex(/^ibeseech_[a-z][a-z0-9_]{0,39}$/),
    optional,
  );
  const activeVersion = reader.read(
    'AUTH_SESSION_KEY_VERSION',
    version,
    optional,
  );
  const digestKey = reader.read('AUTH_SESSION_DIGEST_KEY', key, optional);
  const custodyKey = reader.read('AUTH_SESSION_CUSTODY_KEY', key, optional);
  const previous = reader.read('AUTH_SESSION_PREVIOUS_KEYS', priorKeys, {
    ...optional,
    defaultValue: [],
  });
  const bindingKey = reader.read(
    'AUTH_REGISTRATION_BINDING_KEY',
    key,
    optional,
  );
  const trustedProxyCidrs = reader.read(
    'AUTH_TRUSTED_PROXY_CIDRS',
    proxyNetworks,
    optional,
  );
  const trustedIngress = reader.read(
    'AUTH_TRUSTED_INGRESS',
    z.literal('render-free-edge'),
    optional,
  );
  const developmentSharedRateLimit = reader.flag(
    'AUTH_DEVELOPMENT_SHARED_RATE_LIMIT',
  );
  const firstMissing = (fields: Readonly<Record<string, unknown>>) =>
    Object.keys(fields)
      .filter((name) => fields[name] === undefined)
      .map((name) => reader.unavailable(name));

  function readSupabaseTokenPolicy(): ConfigurationAccess<RuntimeTokenPolicy> {
    if (issuer && audience && signing && environmentClaim) {
      return {
        status: 'configured',
        value: { issuer, audience, algorithms: signing, environmentClaim },
      };
    }
    return {
      status: 'unavailable',
      issues: firstMissing({
        AUTH_SUPABASE_ISSUER: issuer,
        AUTH_SUPABASE_AUDIENCE: audience,
        AUTH_SUPABASE_SIGNING_ALGORITHMS: signing,
        AUTH_SUPABASE_ENVIRONMENT_CLAIM: environmentClaim,
      }),
    };
  }

  function readAuthenticationKeyring(): ConfigurationAccess<RuntimeSessionKeyring> {
    if (!activeVersion || !digestKey || !custodyKey || previous === undefined) {
      return {
        status: 'unavailable',
        issues: firstMissing({
          AUTH_SESSION_KEY_VERSION: activeVersion,
          AUTH_SESSION_DIGEST_KEY: digestKey,
          AUTH_SESSION_CUSTODY_KEY: custodyKey,
          AUTH_SESSION_PREVIOUS_KEYS: previous,
        }),
      };
    }
    const active = { version: activeVersion, digestKey, custodyKey };
    const versions = [activeVersion, ...previous.map((entry) => entry.version)];
    const keys = [active, ...previous].flatMap((entry) => [
      entry.digestKey,
      entry.custodyKey,
    ]);
    if (bindingKey !== undefined) keys.push(bindingKey);
    if (
      new Set(versions).size !== versions.length ||
      new Set(keys).size !== keys.length
    ) {
      return {
        status: 'unavailable',
        issues: [
          {
            variable: 'AUTH_SESSION_PREVIOUS_KEYS',
            code: 'protected',
            severity: 'feature',
          },
        ],
      };
    }
    return { status: 'configured', value: { active, previous, bindingKey } };
  }

  return {
    readSupabaseTokenPolicy,
    readAuthenticationKeyring,
    trustedProxyCidrs,
    trustedIngress,
    developmentSharedRateLimit,
  };
}
