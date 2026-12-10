import { createServer } from 'node:http';
import process from 'node:process';
import next from 'next';
import { founderConfig } from '../src/config/founder.ts';

// Keep the real localhost service running. The private test harness transplants
// only its synthetic loopback Host and same-origin header to the approved origin.
const { host, port } = founderConfig.address;
const canonical = `${host}:${port}`;
const app = next({ dev: false, hostname: host, port });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer((request, response) => {
  const fixture = `127.0.0.1:${server.address().port}`;
  if (request.headers.host !== fixture) {
    response.writeHead(404).end();
    return;
  }
  request.headers.host = canonical;
  if (request.headers.origin === `http://${fixture}`)
    request.headers.origin = `http://${canonical}`;
  void handle(request, response).catch(() => response.end());
});
server.listen(0, '127.0.0.1', () =>
  process.stdout.write(
    `Fixture origin http://127.0.0.1:${server.address().port}\n`,
  ),
);
