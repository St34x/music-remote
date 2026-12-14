// HTTP client for the helper app API v1 (loopback on the phone). No I/O besides the injected fetch.
//
// Simple mode only (docs/protocol.md, "Simple mode"): the token travels as `t` in the query (GET)
// or in a text/plain JSON body (POST /v1/command). No custom header, so the WebView sends plain
// CORS "simple requests" with no preflight, the same kind of request the community Now Playing
// plugin uses to reach its loopback helper.

export type PlayerState = 'playing' | 'paused' | 'stopped' | 'none' | 'no-access';

export type HelperState = {
  rev: number;
  playing: boolean;
  state: PlayerState;
  pkg: string;
  title: string;
  artist: string;
  album: string;
  /** Position in ms. */
  pos: number;
  /** Duration in ms (0 = unknown). */
  dur: number;
  /** Volume step and scale of what volup/voldown move (0/0 = unknown, e.g. an older helper). */
  vol: number;
  volMax: number;
  /** Album art id (helper >= 0.1.6); null = no picture (also when an older helper sends no field). */
  artId: string | null;
};

export type Command = 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'volup' | 'voldown';

/** helper-down: even the plain health GET fails; blocked: health works, authenticated calls do not. */
export type Unreachable = { kind: 'unreachable'; reason: 'helper-down' | 'blocked'; error: string };

export type StateResult =
  | { kind: 'state'; state: HelperState }
  | { kind: 'unchanged' }
  | { kind: 'unauthorized' }
  | Unreachable
  | { kind: 'error'; status: number };

/** refused: the helper answered 200 with `{"ok":false,"error":...}` (no session, cannot seek). */
export type CommandResult =
  | { kind: 'ok' }
  | { kind: 'refused'; error: string }
  | Exclude<StateResult, { kind: 'state' } | { kind: 'unchanged' }>;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ClientOptions = {
  baseUrl: string;
  timeoutMs: number;
  getToken: () => string;
  fetchImpl?: FetchLike;
};

export type BridgeClient = {
  health(): Promise<boolean>;
  state(since?: number): Promise<StateResult>;
  /** `src` (optional) names the input that caused the command; the helper shows it in its command log. */
  command(cmd: Command, src?: string): Promise<CommandResult>;
  /** Relative seek by signed milliseconds (`src` as for command). */
  seek(byMs: number, src?: string): Promise<CommandResult>;
};

/** An authenticated call before the token is added; `body` present = POST. */
export type ApiRequest = { path: string; query: Record<string, string>; body?: Record<string, unknown> };

const STATES: readonly PlayerState[] = ['playing', 'paused', 'stopped', 'none', 'no-access'];

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

/** Validate and normalise a /v1/state body; null when it is not a state object. */
export function parseState(body: unknown): HelperState | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const state = STATES.find((s) => s === b.state);
  if (state === undefined || typeof b.rev !== 'number') return null;
  return {
    rev: b.rev,
    playing: b.playing === true,
    state,
    pkg: str(b.pkg),
    title: str(b.title),
    artist: str(b.artist),
    album: str(b.album),
    pos: num(b.pos),
    dur: num(b.dur),
    vol: num(b.vol),
    volMax: num(b.volMax),
    artId: typeof b.artId === 'string' && b.artId !== '' ? b.artId : null,
  };
}

/** `<img src>` of the album art: GET /v1/art?t=<token>&a=<artId> (the `a` only busts the image cache). */
export function artUrl(baseUrl: string, token: string, artId: string): string {
  return `${baseUrl}/v1/art?${new URLSearchParams({ t: token, a: artId }).toString()}`;
}

/** Path + query and fetch init for one authenticated simple-mode call (no custom headers). */
export function buildRequest(req: ApiRequest, token: string): { path: string; init: RequestInit } {
  const q = new URLSearchParams(req.query);
  if (req.body === undefined) q.set('t', token);
  const qs = q.toString();
  const path = req.path + (qs ? `?${qs}` : '');
  if (req.body === undefined) return { path, init: { method: 'GET' } };
  const body = JSON.stringify({ ...req.body, t: token });
  return { path, init: { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body } };
}

export function createBridgeClient(opts: ClientOptions): BridgeClient {
  const doFetch: FetchLike = opts.fetchImpl ?? ((url, init) => fetch(url, init));

  /** A Response, or the error text when fetch threw (network error, blocked, timeout). */
  async function send(path: string, init: RequestInit): Promise<Response | string> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    try {
      return await doFetch(opts.baseUrl + path, { ...init, signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    } finally {
      clearTimeout(timer);
    }
  }

  async function health(): Promise<boolean> {
    const r = await send('/v1/health', { method: 'GET' });
    if (typeof r === 'string' || !r.ok) return false;
    const body: unknown = await r.json().catch(() => null);
    return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
  }

  /** On a network failure, the health check tells "helper not running" from "blocked by the app". */
  async function authed(req: ApiRequest): Promise<Response | Unreachable> {
    const { path, init } = buildRequest(req, opts.getToken());
    const r = await send(path, init);
    if (typeof r !== 'string') return r;
    const reason = (await health()) ? 'blocked' : 'helper-down';
    return { kind: 'unreachable', reason, error: r };
  }

  /** POST /v1/command with `body`; a 200 whose JSON says `ok:false` is a refusal. */
  async function post(body: Record<string, unknown>): Promise<CommandResult> {
    const r = await authed({ path: '/v1/command', query: {}, body });
    if (!(r instanceof Response)) return r;
    if (r.status === 401) return { kind: 'unauthorized' };
    if (!r.ok) return { kind: 'error', status: r.status };
    const answer: unknown = await r.json().catch(() => null);
    if (typeof answer === 'object' && answer !== null && (answer as { ok?: unknown }).ok === false) {
      return { kind: 'refused', error: str((answer as { error?: unknown }).error) };
    }
    return { kind: 'ok' };
  }

  return {
    health,

    async state(since) {
      const query: Record<string, string> = since === undefined ? {} : { since: String(since) };
      const r = await authed({ path: '/v1/state', query });
      if (!(r instanceof Response)) return r;
      if (r.status === 304) return { kind: 'unchanged' };
      if (r.status === 401) return { kind: 'unauthorized' };
      if (!r.ok) return { kind: 'error', status: r.status };
      const s = parseState(await r.json().catch(() => null));
      return s ? { kind: 'state', state: s } : { kind: 'error', status: r.status };
    },

    command: (cmd, src) => post(src ? { cmd, src } : { cmd }),
    seek: (byMs, src) => {
      const by = Math.round(byMs);
      return post(src ? { cmd: 'seek', by, src } : { cmd: 'seek', by });
    },
  };
}
