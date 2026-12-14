#!/usr/bin/env node
// Mock of the phone helper API v1 for testing the plugin without a phone. Node built-ins only; the
// handler, player and album art live in mock-helper-core.mjs (no Node imports, also used in a page).
//
//   node tools/mock-helper.mjs --token <token> [--port 28901] [--host 127.0.0.1] [--mode normal|none|no-access]
//   MOCK_HELPER_TOKEN=<token> node tools/mock-helper.mjs
//
// Contract (see mock-helper-core.mjs): GET /v1/health, GET /v1/state[?since=rev] (with vol/volMax
// and artId), GET /v1/art (image/png or 404 no-art), POST /v1/command (incl. seek by ms); token as
// X-Bridge-Token header or simple mode `t` (query / POST JSON body); CORS * with OPTIONS preflight.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createMockCore, FAKE_TRACKS, MAX_BODY } from './mock-helper-core.mjs';

export { FAKE_TRACKS };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c) => {
      data += c;
      if (data.length > MAX_BODY) reject(new Error('too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/**
 * Start the mock. Options: token (required), port (default 28901, 0 = any free port), host,
 * mode ('normal' | 'none' | 'no-access'), now (clock for tests), tracks, log (fn or null).
 * Resolves to { url, port, player, setMode, close }.
 */
export async function startMockHelper(opts) {
  const core = createMockCore(opts);
  const log = opts.log === undefined ? (m) => console.log(m) : opts.log;
  const server = createServer(async (req, res) => {
    const path = req.url ?? '/';
    log?.(`${req.method} ${path.replace(/([?&]t=)[^&]*/, '$1<token>')}`);
    let body = null;
    if (req.method === 'POST') body = await readBody(req).catch(() => null);
    const a = core.handle({ method: req.method, url: path, headers: req.headers, body });
    res.writeHead(a.status, a.headers);
    res.end(a.body);
  });
  const host = opts.host ?? '127.0.0.1';
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 28901, host, resolve);
  });
  const port = server.address().port;
  return {
    url: `http://${host}:${port}`,
    port,
    player: core.player,
    setMode: core.setMode,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(arg('port') ?? 28901);
  const m = await startMockHelper({
    token: arg('token') ?? process.env.MOCK_HELPER_TOKEN,
    port,
    host: arg('host'),
    mode: arg('mode'),
  });
  console.log(`mock helper listening on ${m.url}`);
}
