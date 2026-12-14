#!/usr/bin/env node
// Mock of the phone helper API v1 for testing the glasses plugin without a phone. Node built-ins only.
//
//   node tools/mock-helper.mjs --token <token> [--port 28901] [--host 127.0.0.1] [--mode normal|none|no-access]
//   MOCK_HELPER_TOKEN=<token> node tools/mock-helper.mjs
//
// Contract: GET /v1/health (no token) -> {ok:true,v:1}; GET /v1/state[?since=rev] -> state or 304;
// POST /v1/command {cmd: play|pause|toggle|next|prev|volup|voldown} -> {ok:true}, {cmd:seek, by:<ms>}
// -> {ok:true} (moves pos, clamped); state carries vol/volMax (0..15); token required except health
// (401 otherwise), as X-Bridge-Token header or, in simple mode, as `t` in the query / POST JSON
// body (any Content-Type, e.g. text/plain); any one matching is enough, as in the helper; CORS *
// with OPTIONS preflight. pos/dur are milliseconds.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const FAKE_TRACKS = [
  { title: 'Mock Track One', artist: 'Test Artist', album: 'Mock Album', dur: 185000 },
  { title: 'A Much Longer Mock Track Title That Will Not Fit On One Glasses Line', artist: 'Another Test Artist', album: 'Mock Album', dur: 242000 },
  { title: 'Третий трек', artist: 'Исполнитель', album: 'Mock Album', dur: 61000 },
];
const COMMANDS = new Set(['play', 'pause', 'toggle', 'next', 'prev', 'volup', 'voldown', 'seek']);
const VOL_MAX = 15;
const PKG = 'mock.player';
const MAX_BODY = 4096;

function createPlayer(tracks, now) {
  let index = 0;
  let playing = true;
  let posAt = 0; // position at time `since`
  let since = now();
  let rev = 1;
  let vol = 7;
  const pos = () => Math.min(tracks[index].dur, posAt + (playing ? now() - since : 0));
  const changed = () => {
    rev += 1;
  };
  const setPos = (p) => {
    posAt = p;
    since = now();
  };
  const go = (delta) => {
    index = (index + delta + tracks.length) % tracks.length;
    setPos(0);
    changed();
  };
  return {
    snapshot() {
      if (playing && pos() >= tracks[index].dur) go(1);
      const t = tracks[index];
      return { rev, playing, state: playing ? 'playing' : 'paused', pkg: PKG, ...t, pos: pos(), vol, volMax: VOL_MAX };
    },
    command(cmd, by = 0) {
      if (cmd === 'volup' || cmd === 'voldown') {
        vol = Math.max(0, Math.min(VOL_MAX, vol + (cmd === 'volup' ? 1 : -1)));
        return changed();
      }
      if (cmd === 'seek') return (setPos(Math.max(0, Math.min(tracks[index].dur, pos() + by))), changed());
      if (cmd === 'next') return go(1);
      if (cmd === 'prev') return pos() > 3000 ? (setPos(0), changed()) : go(-1);
      const want = cmd === 'toggle' ? !playing : cmd === 'play';
      if (want === playing) return;
      setPos(pos());
      playing = want;
      changed();
    },
    get rev() {
      return rev;
    },
  };
}

function emptyState(mode, rev) {
  return { rev, playing: false, state: mode, pkg: '', title: '', artist: '', album: '', pos: 0, dur: 0, vol: 0, volMax: 0 };
}

/**
 * Like the helper: every presented credential counts (X-Bridge-Token header, `t` in the query on
 * any method, `t` in the POST JSON body); any one equal to the token is enough.
 */
function authorized(req, url, body, token) {
  const bodyToken = body !== null && typeof body === 'object' ? body.t : undefined;
  return [req.headers['x-bridge-token'], url.searchParams.get('t'), bodyToken].includes(token);
}

function send(res, status, body) {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Bridge-Token',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
  });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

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
 * mode ('normal' | 'none' | 'no-access'), now (clock for tests), log (fn or null).
 * Resolves to { url, port, player, setMode, close }.
 */
export async function startMockHelper(opts) {
  const token = opts.token;
  if (!token) throw new Error('mock-helper: a token is required (--token or MOCK_HELPER_TOKEN)');
  const log = opts.log === undefined ? (m) => console.log(m) : opts.log;
  const player = createPlayer(opts.tracks ?? FAKE_TRACKS, opts.now ?? Date.now);
  let mode = opts.mode ?? 'normal';
  const current = () => (mode === 'normal' ? player.snapshot() : emptyState(mode, player.rev));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://mock');
    log?.(`${req.method} ${url.pathname}${url.search.replace(/([?&]t=)[^&]*/, '$1<token>')}`);
    if (req.method === 'OPTIONS') return send(res, 204);
    if (req.method === 'GET' && url.pathname === '/v1/health') return send(res, 200, { ok: true, v: 1 });
    let body = null;
    if (req.method === 'POST') {
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        body = null;
      }
    }
    if (!authorized(req, url, body, token)) return send(res, 401, { ok: false, error: 'unauthorized' });
    if (req.method === 'GET' && url.pathname === '/v1/state') {
      const s = current();
      const since = url.searchParams.get('since');
      return since !== null && Number(since) === s.rev ? send(res, 304) : send(res, 200, s);
    }
    if (req.method === 'POST' && url.pathname === '/v1/command') {
      const cmd = body?.cmd;
      if (!COMMANDS.has(cmd)) return send(res, 400, { ok: false, error: 'unknown-cmd' });
      if (cmd === 'seek' && !Number.isFinite(body.by)) return send(res, 400, { ok: false, error: 'bad-arg' });
      if (mode !== 'normal') return send(res, 200, { ok: false, error: 'no-session' });
      player.command(cmd, Math.round(body.by ?? 0));
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { ok: false, error: 'not found' });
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
    player,
    setMode(m) {
      mode = m;
    },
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
