const founderPort = 3310;

export function localAddress(host: string, port: number) {
  if (host !== '127.0.0.1' || port !== founderPort) {
    throw new Error(
      'Founder Center requires the approved loopback address and port.',
    );
  }
  return Object.freeze({ host, port, origin: `http://${host}:${port}` });
}

export const founderConfig = Object.freeze({
  product: 'iBeseech',
  application: 'Administration Center',
  environment: 'Local',
  address: localAddress('127.0.0.1', founderPort),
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
