export function localAddress(host: string, port: number) {
  if (host !== '127.0.0.1' || port !== 3200) {
    throw new Error(
      'Founder Center requires the approved loopback address and port.',
    );
  }
  return Object.freeze({ host, port, origin: 'http://127.0.0.1:3200' });
}

export const founderConfig = Object.freeze({
  product: 'iBeseech',
  application: 'Administration Center',
  environment: 'Local',
  address: localAddress('127.0.0.1', 3200),
  backend: 'disconnected',
  admin: 'unavailable',
});

export function founderLoopbackOrigin(host: string | null) {
  const { address } = founderConfig;
  if (
    host === `${address.host}:${address.port}` ||
    host === `localhost:${address.port}`
  )
    return `http://${host}`;
  return undefined;
}
