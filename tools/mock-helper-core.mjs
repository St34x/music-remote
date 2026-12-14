// Mock of the phone helper API v1: the request handler, the fake player and a generated album art,
// without any Node import, so the same code runs in the node server (tools/mock-helper.mjs) and in
// a browser page (tools/render-phone.mjs). pos/dur are milliseconds.
//
// Contract: GET /v1/health (no token) -> {ok:true,v:1}; GET /v1/state[?since=rev] -> state or 304;
// state carries vol/volMax (0..15) and artId (12 hex chars of a hash of the image, null when the
// track has no art); GET /v1/art -> image/png of the current track, 404 {ok:false,error:"no-art"}
// when it has none; POST /v1/command {cmd: play|pause|toggle|next|prev|volup|voldown} -> {ok:true},
// {cmd:seek, by:<ms>} -> {ok:true} (moves pos, clamped); token required except health (401
// otherwise), as X-Bridge-Token header or, in simple mode, as `t` in the query / POST JSON body;
// any one matching is enough, as in the helper; CORS * with OPTIONS preflight.

export const FAKE_TRACKS = [
  { title: 'Mock Track One', artist: 'Test Artist', album: 'Mock Album', dur: 185000, art: 0 },
  { title: 'A Much Longer Mock Track Title That Will Not Fit On One Glasses Line', artist: 'Another Test Artist', album: 'Mock Album', dur: 242000, art: 1 },
  { title: 'Третий трек', artist: 'Исполнитель', album: 'Mock Album', dur: 61000, art: null },
];
const COMMANDS = new Set(['play', 'pause', 'toggle', 'next', 'prev', 'volup', 'voldown', 'seek']);
const VOL_MAX = 15;
const PKG = 'mock.player';
export const MAX_BODY = 4096;
const ART_SIDE = 160;

// ---- PNG (stored deflate, no compression library needed) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32(n) {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

function chunk(type, data) {
  const head = [...type].map((c) => c.charCodeAt(0));
  const body = new Uint8Array([...head, ...data]);
  return [...u32(data.length), ...body, ...u32(crc32(body))];
}

function zlibStored(raw) {
  const out = [0x78, 0x01];
  for (let i = 0; i < raw.length; i += 65535) {
    const part = raw.subarray(i, i + 65535);
    const last = i + 65535 >= raw.length ? 1 : 0;
    out.push(last, part.length & 255, part.length >>> 8, ~part.length & 255, (~part.length >>> 8) & 255);
    for (const b of part) out.push(b);
  }
  let a = 1;
  let b = 0;
  for (const x of raw) {
    a = (a + x) % 65521;
    b = (b + a) % 65521;
  }
  out.push(...u32(((b << 16) | a) >>> 0));
  return out;
}

/** RGB PNG of w x h from pixel(x, y) -> [r, g, b]. */
export function png(w, h, pixel) {
  const raw = new Uint8Array((w * 3 + 1) * h);
  let i = 0;
  for (let y = 0; y < h; y++) {
    raw[i++] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      raw[i++] = r;
      raw[i++] = g;
      raw[i++] = b;
    }
  }
  const ihdr = [...u32(w), ...u32(h), 8, 2, 0, 0, 0];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  return new Uint8Array([...sig, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibStored(raw)), ...chunk('IEND', [])]);
}

const mix = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * Math.max(0, Math.min(1, t))));

/** Generated cover (our own drawing): sky gradient, striped sun, grid floor; `variant` shifts the colours. */
export function coverArt(variant, side = ART_SIDE) {
  const top = variant ? [12, 46, 64] : [20, 24, 61];
  const mid = variant ? [32, 110, 120] : [110, 42, 107];
  const low = variant ? [240, 200, 90] : [240, 136, 74];
  const horizon = side * 0.72;
  return png(side, side, (x, y) => {
    const v = y / side;
    if (y >= horizon) {
      const gx = Math.abs(((x - side / 2) / (y - horizon + 8)) * 6) % 1 < 0.12;
      const gy = Math.sqrt((y - horizon) / (side - horizon)) * 7 % 1 < 0.14;
      return gx || gy ? [192, 75, 160] : [26, 16, 51];
    }
    const sky = v < 0.55 ? mix(top, mid, v / 0.55) : mix(mid, low, (v - 0.55) / 0.45);
    const dx = x - side / 2;
    const dy = y - side * 0.56;
    const r = side * 0.26;
    const inSun = dx * dx + dy * dy < r * r;
    const stripe = dy > 0 && (dy / r) * 6 % 1 < 0.25;
    return inSun && !stripe ? mix([255, 226, 122], [255, 94, 126], (dy + r) / (2 * r)) : sky;
  });
}

/** 12 hex chars of an FNV-1a hash of the bytes (two 32-bit lanes). */
export function artIdOf(bytes) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const b of bytes) {
    h1 = Math.imul(h1 ^ b, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ b, 2246822519) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

export function createPlayer(tracks, now, pkg = PKG) {
  let index = 0;
  let playing = true;
  let posAt = 0; // position at time `since`
  let since = now();
  let rev = 1;
  let vol = 7;
  const arts = tracks.map((t) => (t.art === null || t.art === undefined ? null : coverArt(t.art)));
  const ids = arts.map((a) => (a ? artIdOf(a) : null));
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
      const { art: _art, ...t } = tracks[index];
      return { rev, playing, state: playing ? 'playing' : 'paused', pkg, ...t, pos: pos(), vol, volMax: VOL_MAX, artId: ids[index] };
    },
    art() {
      return arts[index];
    },
    volume() {
      return { vol, volMax: VOL_MAX };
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
    /** Something outside the player changed (mode): move rev, as the helper does on any change. */
    touch() {
      changed();
    },
    get rev() {
      return rev;
    },
  };
}

function emptyState(mode, rev, player) {
  // `none` still reports the music stream volume (as the helper does); no-access knows nothing.
  const vol = mode === 'none' ? player.volume() : { vol: 0, volMax: 0 };
  return { rev, playing: false, state: mode, pkg: '', title: '', artist: '', album: '', pos: 0, dur: 0, ...vol, artId: null };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Bridge-Token',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
};

/** JSON answer (body undefined = empty). */
function answer(status, body) {
  const headers = { ...CORS, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  return { status, headers, body: body === undefined ? undefined : JSON.stringify(body) };
}

/**
 * Like the helper: every presented credential counts (X-Bridge-Token header, `t` in the query on
 * any method, `t` in the POST JSON body); any one equal to the token is enough.
 */
function authorized(headers, url, body, token) {
  const bodyToken = body !== null && typeof body === 'object' ? body.t : undefined;
  return [headers['x-bridge-token'], url.searchParams.get('t'), bodyToken].includes(token);
}

/**
 * The mock helper without a socket: handle({method, url, headers, body}) -> {status, headers, body}
 * (url = path + query, headers lower-case, body = request text or null; answer body = string,
 * Uint8Array or undefined). Options: token (required), tracks, pkg, mode, now.
 */
export function createMockCore(opts) {
  const token = opts.token;
  if (!token) throw new Error('mock-helper: a token is required (--token or MOCK_HELPER_TOKEN)');
  const player = createPlayer(opts.tracks ?? FAKE_TRACKS, opts.now ?? Date.now, opts.pkg);
  let mode = opts.mode ?? 'normal';
  const current = () => (mode === 'normal' ? player.snapshot() : emptyState(mode, player.rev, player));

  function handle(req) {
    const url = new URL(req.url ?? '/', 'http://mock');
    if (req.method === 'OPTIONS') return answer(204);
    if (req.method === 'GET' && url.pathname === '/v1/health') return answer(200, { ok: true, v: 1 });
    let body = null;
    if (req.method === 'POST') {
      try {
        body = JSON.parse(req.body ?? '');
      } catch {
        body = null;
      }
    }
    if (!authorized(req.headers ?? {}, url, body, token)) return answer(401, { ok: false, error: 'unauthorized' });
    if (req.method === 'GET' && url.pathname === '/v1/state') {
      const s = current();
      const sinceRev = url.searchParams.get('since');
      return sinceRev !== null && Number(sinceRev) === s.rev ? answer(304) : answer(200, s);
    }
    if (req.method === 'GET' && url.pathname === '/v1/art') {
      const image = mode === 'normal' ? player.art() : null;
      if (!image) return answer(404, { ok: false, error: 'no-art' });
      return { status: 200, headers: { ...CORS, 'Content-Type': 'image/png' }, body: image };
    }
    if (req.method === 'POST' && url.pathname === '/v1/command') {
      const cmd = body?.cmd;
      if (!COMMANDS.has(cmd)) return answer(400, { ok: false, error: 'unknown-cmd' });
      if (cmd === 'seek' && !Number.isFinite(body.by)) return answer(400, { ok: false, error: 'bad-arg' });
      if (mode !== 'normal') return answer(200, { ok: false, error: 'no-session' });
      player.command(cmd, Math.round(body.by ?? 0));
      return answer(200, { ok: true });
    }
    return answer(404, { ok: false, error: 'not found' });
  }

  return {
    handle,
    player,
    setMode(m) {
      if (m !== mode) player.touch();
      mode = m;
    },
  };
}
