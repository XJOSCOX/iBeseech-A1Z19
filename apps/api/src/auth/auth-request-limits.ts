import { createHmac } from 'node:crypto';
import { BlockList, isIP, SocketAddress } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { ApplicationError } from '../common/errors/application-error.js';

export type AuthClientResolver = (
  request: Pick<FastifyRequest, 'raw' | 'headers'>,
) => string | undefined;

type Ingress =
  | { readonly kind: 'local' }
  | { readonly kind: 'proxy'; readonly networks: readonly string[] }
  | { readonly kind: 'render-free-edge' };

const renderHosts = new Set([
  'api-dev.ibeseech.com',
  'ibeseech-api-dev.onrender.com',
]);

export function isRenderAuthHost(host: string | undefined): boolean {
  return !!host && renderHosts.has(host.toLowerCase().replace(/:443$/, ''));
}

export function headerFieldCount(
  request: Pick<FastifyRequest, 'raw' | 'headers'>,
  name: string,
): number {
  return request.raw.rawHeaders.filter(
    (field, index) => index % 2 === 0 && field.toLowerCase() === name,
  ).length;
}
type RateOperation =
  | 'legal'
  | 'email'
  | 'password'
  | 'register'
  | 'restore'
  | 'refresh'
  | 'status'
  | 'onboarding'
  | 'discovery'
  | 'signout'
  | 'revoke';

const budgets: Readonly<Record<RateOperation, readonly [number, number]>> = {
  legal: [12, 6],
  email: [12, 6],
  password: [5, 5],
  register: [2, 2],
  restore: [12, 8],
  refresh: [12, 8],
  status: [30, 20],
  onboarding: [60, 35],
  discovery: [60, 35],
  signout: [12, 10],
  revoke: [6, 3],
};

function canonicalAddress(
  value: string | undefined,
): { family: 'ipv4' | 'ipv6'; address: string } | undefined {
  if (!value || value.includes('%')) return;
  const version = isIP(value);
  if (!version) return;
  const family = version === 4 ? 'ipv4' : 'ipv6';
  const address = new SocketAddress({ family, address: value }).address;
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4)
    return { family: 'ipv4' as const, address: address.slice(7) };
  return { family, address };
}

function edgeAddress(request: Pick<FastifyRequest, 'raw' | 'headers'>) {
  // Fastify proxy trust stays off. Reject duplicate or list-valued fields.
  const client = request.headers['cf-connecting-ip'];
  if (
    headerFieldCount(request, 'cf-connecting-ip') !== 1 ||
    typeof client !== 'string'
  )
    return;
  return canonicalAddress(client)?.address;
}

export function authClientResolver(ingress: Ingress): AuthClientResolver {
  if (ingress.kind === 'local')
    return (request) =>
      canonicalAddress(request.raw.socket.remoteAddress)?.address;
  if (ingress.kind === 'render-free-edge')
    return (request) => {
      // This opt-in assumes Render's public-only Free ingress overwrites the
      // client header on both approved hostnames. The Host is scope, not proof.
      if (isRenderAuthHost(request.headers.host)) return edgeAddress(request);
    };
  const trusted = new BlockList();
  for (const network of ingress.networks) {
    const [address, prefix] = network.split('/');
    const canonical = canonicalAddress(address);
    if (
      !address ||
      !prefix ||
      !canonical ||
      (canonical.family === 'ipv4' && isIP(address) !== 4)
    )
      throw new Error('Invalid trusted proxy range.');
    trusted.addSubnet(canonical.address, Number(prefix), canonical.family);
  }
  return (request) => {
    const peer = canonicalAddress(request.raw.socket.remoteAddress);
    if (!peer || !trusted.check(peer.address, peer.family)) return;
    return edgeAddress(request);
  };
}

export class AuthRequestLimits {
  private resetAt = 0;
  private counts = new Map<string, number>();

  constructor(
    private readonly key: Uint8Array,
    private readonly now = () => performance.now(),
  ) {}

  consume(
    operation: RateOperation,
    dimension: 'client' | 'identity' | 'development-shared',
    value: string,
  ) {
    const now = this.now();
    if (now >= this.resetAt) {
      this.resetAt = now + 60_000;
      this.counts = new Map();
    }
    const digest = createHmac('sha256', this.key)
      .update(`ibeseech.auth-rate.v1\0${operation}\0${dimension}\0${value}`)
      .digest('base64url');
    const count = this.counts.get(digest);
    const limit = budgets[operation][dimension === 'identity' ? 1 : 0];
    if (
      (count ?? 0) >= limit ||
      (count === undefined && this.counts.size >= 16_384)
    )
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: Math.max(1, Math.ceil((this.resetAt - now) / 1000)),
      });
    this.counts.set(digest, (count ?? 0) + 1);
  }
}
