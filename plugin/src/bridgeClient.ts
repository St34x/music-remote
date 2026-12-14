// HTTP client for the helper app API v1 (loopback on the phone). No I/O besides the injected fetch.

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
};

export type Command = 'play' | 'pause' | 'toggle' | 'next' | 'prev';

export type StateResult =
  | { kind: 'state'; state: HelperState }
  | { kind: 'unchanged' }
  | { kind: 'unauthorized' }
  | { kind: 'unreachable'; error: string }
  | { kind: 'error'; status: number };

export type CommandResult = { kind: 'ok' } | Exclude<StateResult, { kind: 'state' } | { kind: 'unchanged' }>;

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
  command(cmd: Command): Promise<CommandResult>;
};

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
  };
}

export function createBridgeClient(opts: ClientOptions): BridgeClient {
  const doFetch: FetchLike = opts.fetchImpl ?? ((url, init) => fetch(url, init));

  async function request(path: string, init: RequestInit, auth: boolean): Promise<Response | string> {
    const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
    if (auth) headers['X-Bridge-Token'] = opts.getToken();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    try {
      return await doFetch(opts.baseUrl + path, { ...init, headers, signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      return e instanceof Error ? e.message || e.name : String(e);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async health() {
      const r = await request('/v1/health', { method: 'GET' }, false);
      if (typeof r === 'string' || !r.ok) return false;
      const body: unknown = await r.json().catch(() => null);
      return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
    },

    async state(since) {
      const q = since === undefined ? '' : `?since=${since}`;
      const r = await request('/v1/state' + q, { method: 'GET' }, true);
      if (typeof r === 'string') return { kind: 'unreachable', error: r };
      if (r.status === 304) return { kind: 'unchanged' };
      if (r.status === 401) return { kind: 'unauthorized' };
      if (!r.ok) return { kind: 'error', status: r.status };
      const s = parseState(await r.json().catch(() => null));
      return s ? { kind: 'state', state: s } : { kind: 'error', status: r.status };
    },

    async command(cmd) {
      const init: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd }),
      };
      const r = await request('/v1/command', init, true);
      if (typeof r === 'string') return { kind: 'unreachable', error: r };
      if (r.status === 401) return { kind: 'unauthorized' };
      if (!r.ok) return { kind: 'error', status: r.status };
      return { kind: 'ok' };
    },
  };
}
