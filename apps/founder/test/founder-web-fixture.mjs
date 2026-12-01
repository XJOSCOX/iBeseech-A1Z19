import { createServer } from 'node:http';
import process from 'node:process';
import next from 'next';

// Keep the real localhost service running. The private test harness transplants
// only its synthetic loopback Host and same-origin header to the approved origin.
const canonical = '127.0.0.1:3200';
const app = next({ dev: false, hostname: '127.0.0.1', port: 3200 });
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
