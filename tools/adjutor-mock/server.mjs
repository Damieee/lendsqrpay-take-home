import http from 'node:http';

const port = Number(process.env.PORT ?? 4010);
let latencyMs = Number(process.env.KARMA_LATENCY_MS ?? 150);
let mode = 'ok';
const blacklist = new Set(
  (process.env.KARMA_BLACKLIST ?? 'fraud@example.ng,08099999999')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
);

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    send(res, 200, { status: 'ok', latencyMs });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/__control/latency') {
    const body = await readBody(req);
    latencyMs = Math.max(0, Number(body.ms ?? latencyMs));
    send(res, 200, { latencyMs });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/__control/mode') {
    const body = await readBody(req);
    mode = ['ok', 'error', 'hang'].includes(body.mode) ? body.mode : 'ok';
    send(res, 200, { mode });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/__control/blacklist') {
    const body = await readBody(req);
    const identity = String(body.identity ?? '').toLowerCase();
    if (identity) {
      if (body.blacklisted === false) {
        blacklist.delete(identity);
      } else {
        blacklist.add(identity);
      }
    }
    send(res, 200, { identity, blacklisted: blacklist.has(identity) });
    return;
  }

  const match = url.pathname.match(/^\/v2\/verification\/karma\/(.+)$/);
  if (req.method === 'GET' && match) {
    const identity = decodeURIComponent(match[1]).toLowerCase();
    if (mode === 'hang') {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    if (mode === 'error') {
      send(res, 503, { status: 'error', message: 'Service temporarily unavailable', data: null });
      return;
    }
    if (blacklist.has(identity)) {
      send(res, 200, {
        status: 'success',
        message: 'Successful',
        data: { karma_identity: identity, amount_in_contention: '0.00', reason: 'Loan default', default_date: '2024-03-12' },
      });
      return;
    }
    send(res, 404, { status: 'error', message: 'Identity not found in karma ecosystem', data: null });
    return;
  }

  send(res, 404, { status: 'error', message: 'Not found' });
});

server.listen(port, () => {
  process.stdout.write(`adjutor-mock listening on ${port} with ${latencyMs}ms latency\n`);
});
