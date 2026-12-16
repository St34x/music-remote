import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeClient } from '../src/bridgeClient.ts';
import type { BridgeClient, StateResult } from '../src/bridgeClient.ts';
import { createController, deriveView } from '../src/controller.ts';
import type { Timers } from '../src/controller.ts';
import { defaultSettings } from '../src/config.ts';
import { startMockHelper } from '../../tools/mock-helper.mjs';

/** Manual clock: timers fire only when the test advances time. */
function fakeTimers() {
  let now = 0;
  let id = 0;
  const jobs = new Map<number, { at: number; fn: () => void; every?: number }>();
  const timers: Timers = {
    now: () => now,
    setTimeout: (fn, ms) => (jobs.set(++id, { at: now + ms, fn }), id),
    clearTimeout: (h) => void jobs.delete(h as number),
    setInterval: (fn, ms) => (jobs.set(++id, { at: now + ms, fn, every: ms }), id),
    clearInterval: (h) => void jobs.delete(h as number),
  };
  const nextDelay = (): number | null => {
    const due = [...jobs.values()].map((j) => j.at - now);
    return due.length ? Math.min(...due) : null;
  };
  async function advance(ms: number) {
    await new Promise((r) => setImmediate(r));
    const end = now + ms;
    for (;;) {
      const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [k, j] = due;
      now = j.at;
      if (j.every) j.at += j.every;
      else jobs.delete(k);
      j.fn();
      await new Promise((r) => setImmediate(r));
    }
    now = end;
  }
  return { timers, advance, nextDelay };
}

function scripted(results: StateResult[]): BridgeClient & { calls: (number | undefined)[] } {
  const calls: (number | undefined)[] = [];
  return {
    calls,
    health: async () => true,
    state: async (since) => {
      calls.push(since);
      return results.length > 1 ? results.shift()! : results[0];
    },
    command: async () => ({ kind: 'ok' }),
  };
}

const playing = { rev: 3, playing: true, state: 'playing' as const, pkg: 'p', title: 'T', artist: 'A', album: '', pos: 10000, dur: 60000 };

describe('controller', () => {
  it('deriveView picks error screens before track data', () => {
    assert.equal(deriveView('unpaired', playing, 0).kind, 'unpaired');
    assert.equal(deriveView('unauthorized', playing, 0).kind, 'wrong-token');
    assert.equal(deriveView('helper-down', playing, 0).kind, 'helper-down');
    assert.equal(deriveView('blocked', playing, 0).kind, 'blocked');
    assert.equal(deriveView('helper-error', playing, 0).kind, 'helper-error');
    assert.equal(deriveView('ok', null, 0).kind, 'connecting');
    assert.equal(deriveView('ok', { ...playing, state: 'no-access' }, 0).kind, 'no-access');
    assert.equal(deriveView('ok', { ...playing, state: 'none' }, 0).kind, 'nothing');
    const v = deriveView('ok', playing, 2500);
    assert.equal(v.kind === 'track' && v.pos, 12500);
    const p = deriveView('ok', { ...playing, playing: false, state: 'paused' }, 2500);
    assert.equal(p.kind === 'track' && p.pos, 10000);
  });

  it('polls every 1 s with since=rev, ticks progress locally on 304', async () => {
    const ft = fakeTimers();
    const client = scripted([{ kind: 'state', state: playing }, { kind: 'unchanged' }]);
    const texts: string[] = [];
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => true, onText: (t) => texts.push(t), timers: ft.timers });
    ctl.start();
    await ft.advance(0);
    assert.equal(texts.at(-1), '> Music Remote\nT\nA\n00:10 / 01:00');
    await ft.advance(3000);
    assert.deepEqual(client.calls, [undefined, 3, 3, 3]);
    assert.equal(texts.at(-1), '> Music Remote\nT\nA\n00:13 / 01:00');
    ctl.stop();
  });

  it('backs off to 5 s while the helper is not running and recovers', async () => {
    const ft = fakeTimers();
    const client = scripted([{ kind: 'unreachable', reason: 'helper-down', error: 'x' }]);
    const links: string[] = [];
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => true, onText: () => {}, onLink: (l) => links.push(l), timers: ft.timers });
    ctl.start();
    await ft.advance(0);
    assert.equal(ctl.text, 'Music Remote\nInstall and start Music Remote\nHelper (Android) on this phone');
    assert.ok(ctl.text.trim().length > 0, 'glasses are never blank while the helper is missing');
    await ft.advance(4900);
    assert.equal(client.calls.length, 1);
    await ft.advance(200);
    assert.equal(client.calls.length, 2);
    assert.deepEqual(links, ['helper-down']);
    ctl.stop();
  });

  it('glasses text per failure: blocked, wrong token, helper error, then back to the track', async () => {
    const ft = fakeTimers();
    const client = scripted([
      { kind: 'unreachable', reason: 'blocked', error: 'TypeError: Failed to fetch' },
      { kind: 'unauthorized' },
      { kind: 'error', status: 500 },
      { kind: 'state', state: playing },
    ]);
    const texts: string[] = [];
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => true, onText: (t) => texts.push(t), timers: ft.timers });
    ctl.start();
    await ft.advance(15000);
    assert.deepEqual(texts.slice(1, 5), ['Music Remote\nBlocked by app', 'Music Remote\nWrong token', 'Music Remote\nHelper error', '> Music Remote\nT\nA\n00:10 / 01:00']);
    ctl.stop();
  });

  it('a failed command sets the link from its reason', async () => {
    const client = scripted([{ kind: 'unreachable', reason: 'helper-down', error: 'x' }]);
    client.command = async () => ({ kind: 'unreachable', reason: 'blocked', error: 'x' });
    const links: string[] = [];
    const ft = fakeTimers();
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => true, onText: () => {}, onLink: (l) => links.push(l), timers: ft.timers });
    await ctl.command('toggle');
    assert.deepEqual(links, ['blocked', 'helper-down']);
  });

  it('no token, helper answers /v1/health: asks to paste the token; never calls the authenticated API', async () => {
    const ft = fakeTimers();
    const client = scripted([{ kind: 'unchanged' }]);
    const links: string[] = [];
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => false, onText: () => {}, onLink: (l) => links.push(l), timers: ft.timers });
    ctl.start();
    await ft.advance(6000);
    assert.equal(ctl.text, 'Music Remote\nOpen Music Remote on your phone\nand paste the helper token');
    assert.deepEqual(links, ['unpaired']);
    assert.equal(client.calls.length, 0);
    ctl.stop();
  });

  it('no token, helper not reachable: asks to install and start the helper, then recovers once it runs', async () => {
    const ft = fakeTimers();
    const client = scripted([{ kind: 'unchanged' }]);
    let up = false;
    let probes = 0;
    client.health = async () => {
      probes += 1;
      return up;
    };
    const links: string[] = [];
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => false, onText: () => {}, onLink: (l) => links.push(l), timers: ft.timers });
    ctl.start();
    await ft.advance(0);
    assert.equal(ctl.text, 'Music Remote\nInstall and start Music Remote\nHelper (Android) on this phone');
    assert.ok(ctl.text.trim().length > 0);
    up = true;
    await ft.advance(defaultSettings.unreachableIntervalMs);
    assert.equal(ctl.text, 'Music Remote\nOpen Music Remote on your phone\nand paste the helper token');
    assert.deepEqual(links, ['helper-down', 'unpaired']);
    assert.ok(probes >= 2);
    assert.equal(client.calls.length, 0);
    ctl.stop();
  });

  it('no token and a health probe that throws counts as helper not reachable', async () => {
    const ft = fakeTimers();
    const client = scripted([{ kind: 'unchanged' }]);
    client.health = async () => {
      throw new Error('boom');
    };
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => false, onText: () => {}, timers: ft.timers });
    ctl.start();
    await ft.advance(0);
    assert.match(ctl.text, /Install and start/);
    ctl.stop();
  });
});

describe('controller against the mock helper', () => {
  let mock: { url: string; close(): Promise<void> };
  before(async () => {
    mock = await startMockHelper({ token: 'tok', port: 0, log: null });
  });
  after(async () => {
    await mock.close();
  });

  it('a command re-polls at once and shows the new state', async () => {
    const client = createBridgeClient({ baseUrl: mock.url, timeoutMs: 2000, getToken: () => 'tok' });
    const texts: string[] = [];
    const ft = fakeTimers();
    const ctl = createController({ client, settings: defaultSettings, hasToken: () => true, onText: (t) => texts.push(t), timers: ft.timers });
    await ctl.pollNow();
    assert.match(ctl.text, /^> Music Remote\nMock Track One\n/);
    await ctl.command('toggle');
    assert.match(ctl.text, /^\|\| Music Remote\nMock Track One\n/);
    await ctl.command('next');
    assert.match(ctl.text, /\nA Much Longer Mock Track Title.*\.\.\.\nAnother Test Artist\n/);
    ctl.stop();
  });
});
