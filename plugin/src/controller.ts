// Polling loop + view state. No SDK and no DOM: output goes through callbacks, timers are injectable.
import type { BridgeClient, Command, CommandResult, HelperState } from './bridgeClient.ts';
import { renderText } from './layout.ts';
import type { View } from './layout.ts';
import type { Settings } from './config.ts';

/**
 * helper-down: health GET fails; blocked: health works, authenticated calls fail at the network level;
 * helper-error: the helper answered with an unexpected HTTP status.
 */
export type Link = 'connecting' | 'ok' | 'helper-down' | 'blocked' | 'helper-error' | 'unauthorized' | 'unpaired';

export type Timers = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
};

export type ControllerDeps = {
  client: BridgeClient;
  settings: Settings;
  hasToken: () => boolean;
  /** Called with the full container text, only when it changed. */
  onText: (text: string) => void;
  onLink?: (link: Link) => void;
  /** Called on every render (poll answers and the local tick) with the view and the last state. */
  onView?: (view: View, state: HelperState | null) => void;
  timers?: Timers;
};

const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

/** Which screen to show for a link status and the last known player state. */
export function deriveView(link: Link, s: HelperState | null, elapsedMs: number): View {
  if (link === 'unpaired') return { kind: 'unpaired' };
  if (link === 'unauthorized') return { kind: 'wrong-token' };
  if (link === 'helper-down' || link === 'blocked' || link === 'helper-error') return { kind: link };
  if (!s) return { kind: 'connecting' };
  if (s.state === 'no-access') return { kind: 'no-access' };
  if (s.state === 'none' || (!s.title && !s.artist)) return { kind: 'nothing' };
  const pos = s.playing ? s.pos + Math.max(0, elapsedMs) : s.pos;
  return { kind: 'track', state: s.state, title: s.title, artist: s.artist, pos, dur: s.dur };
}

export function createController(deps: ControllerDeps) {
  const t = deps.timers ?? realTimers;
  const { client, settings } = deps;
  let link: Link = 'connecting';
  let state: HelperState | null = null;
  let fetchedAt = 0;
  let lastText = '';
  let pollTimer: unknown = null;
  let tickTimer: unknown = null;
  let inFlight = false;
  let again = false;
  let running = false;

  function setLink(next: Link): void {
    if (next === link) return;
    link = next;
    deps.onLink?.(link);
  }

  function render(): void {
    const view = deriveView(link, state, t.now() - fetchedAt);
    const text = renderText(view, settings);
    if (text !== lastText) {
      lastText = text;
      deps.onText(text);
    }
    deps.onView?.(view, state);
  }

  function schedule(): void {
    if (!running) return;
    if (pollTimer !== null) t.clearTimeout(pollTimer);
    const ms = link === 'ok' || link === 'connecting' ? settings.pollIntervalMs : settings.unreachableIntervalMs;
    pollTimer = t.setTimeout(() => void poll(), ms);
  }

  async function poll(): Promise<void> {
    if (inFlight) {
      again = true;
      return;
    }
    inFlight = true;
    try {
      if (!deps.hasToken()) {
        // First run: /v1/health needs no token, so it tells "helper not installed or not running"
        // (no answer) from "helper is up, token still to be pasted" (answer).
        setLink((await client.health().catch(() => false)) ? 'unpaired' : 'helper-down');
        return;
      }
      const r = await client.state(state?.rev);
      if (r.kind === 'state') {
        state = r.state;
        fetchedAt = t.now();
        setLink('ok');
      } else if (r.kind === 'unchanged') setLink('ok');
      else if (r.kind === 'unauthorized') setLink('unauthorized');
      else if (r.kind === 'unreachable') setLink(r.reason);
      else setLink('helper-error');
    } finally {
      inFlight = false;
      render();
      if (again) {
        again = false;
        void poll();
      } else schedule();
    }
  }

  async function afterCommand(r: CommandResult): Promise<CommandResult> {
    if (r.kind === 'unauthorized') setLink('unauthorized');
    else if (r.kind === 'unreachable') setLink(r.reason);
    await poll();
    return r;
  }

  return {
    start(): void {
      if (running) return;
      running = true;
      render();
      tickTimer = t.setInterval(render, settings.tickIntervalMs);
      void poll();
    },
    stop(): void {
      running = false;
      if (pollTimer !== null) t.clearTimeout(pollTimer);
      if (tickTimer !== null) t.clearInterval(tickTimer);
      pollTimer = tickTimer = null;
    },
    /** Poll at once (after a command or a new token). */
    pollNow(): Promise<void> {
      return poll();
    },
    /** Token changed: forget the old state and poll at once. */
    resetAndPoll(): Promise<void> {
      state = null;
      setLink('connecting');
      render();
      return poll();
    },
    async command(cmd: Command, src?: string): Promise<CommandResult> {
      return afterCommand(await client.command(cmd, src));
    },
    /** Relative seek; like command, polls at once afterwards. */
    async seek(byMs: number, src?: string): Promise<CommandResult> {
      return afterCommand(await client.seek(byMs, src));
    },
    get link(): Link {
      return link;
    },
    get text(): string {
      return lastText;
    },
  };
}

export type Controller = ReturnType<typeof createController>;
