import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, createBridgeClient, parseState } from '../src/bridgeClient.ts';
import type { FetchLike } from '../src/bridgeClient.ts';
import { startMockHelper } from '../../tools/mock-helper.mjs';

const TOKEN = 'test-token-0123456789abcdef';

/** CORS-safelisted request headers for a simple request (no preflight). */
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-language', 'content-type']);
const SAFE_TYPES = new Set(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']);

function assertSimpleRequest(init: RequestInit | undefined): void {
  assert.ok(['GET', 'POST', 'HEAD'].includes(init?.method ?? 'GET'), 'simple method');
  for (const [k, v] of Object.entries((init?.headers as Record<string, string> | undefined) ?? {})) {
    assert.ok(SAFE_HEADERS.has(k.toLowerCase()), `header ${k} would trigger a preflight`);
    if (k.toLowerCase() === 'content-type') assert.ok(SAFE_TYPES.has(v.split(';')[0].trim()), `content-type ${v}`);
  }
}

describe('bridge client against the mock helper', () => {
  let mock: { url: string; close(): Promise<void>; setMode(m: string): void };
  let token = TOKEN;
  const seen: { url: string; init?: RequestInit }[] = [];
  const spyFetch: FetchLike = (url, init) => {
    seen.push({ url, init });
    return fetch(url, init);
  };
  const client = () => createBridgeClient({ baseUrl: mock.url, timeoutMs: 2000, getToken: () => token, fetchImpl: spyFetch });

  before(async () => {
    mock = await startMockHelper({ token: TOKEN, port: 0, log: null });
  });
  after(async () => {
    await mock.close();
  });

  it('health needs no token', async () => {
    token = '';
    assert.equal(await client().health(), true);
    token = TOKEN;
  });

  it('state with the right token returns a full state', async () => {
    const r = await client().state();
    assert.equal(r.kind, 'state');
    if (r.kind !== 'state') return;
    assert.equal(r.state.state, 'playing');
    assert.equal(r.state.title, 'Mock Track One');
    assert.equal(r.state.artist, 'Test Artist');
    assert.ok(r.state.dur > 0);
    assert.equal(typeof r.state.rev, 'number');
  });

  it('wrong or missing token gives unauthorized (401) for state and command', async () => {
    token = 'wrong';
    assert.deepEqual(await client().state(), { kind: 'unauthorized' });
    assert.deepEqual(await client().command('toggle'), { kind: 'unauthorized' });
    token = '';
    assert.deepEqual(await client().state(), { kind: 'unauthorized' });
    token = TOKEN;
  });

  it('since=current rev gives unchanged (304); an older rev gives the state', async () => {
    const first = await client().state();
    assert.equal(first.kind, 'state');
    if (first.kind !== 'state') return;
    assert.deepEqual(await client().state(first.state.rev), { kind: 'unchanged' });
    const older = await client().state(first.state.rev - 1);
    assert.equal(older.kind, 'state');
  });

  it('command changes the state and bumps rev', async () => {
    const c = client();
    const s0 = await c.state();
    assert.equal(s0.kind, 'state');
    if (s0.kind !== 'state') return;
    assert.deepEqual(await c.command('toggle'), { kind: 'ok' });
    const s1 = await c.state(s0.state.rev);
    assert.equal(s1.kind, 'state');
    if (s1.kind !== 'state') return;
    assert.equal(s1.state.playing, !s0.state.playing);
    assert.ok(s1.state.rev > s0.state.rev);
    assert.deepEqual(await c.command('next'), { kind: 'ok' });
    const s2 = await c.state(s1.state.rev);
    assert.equal(s2.kind === 'state' && s2.state.title, 'A Much Longer Mock Track Title That Will Not Fit On One Glasses Line');
    assert.deepEqual(await c.command('prev'), { kind: 'ok' });
    const s3 = await c.state();
    assert.equal(s3.kind === 'state' && s3.state.title, 'Mock Track One');
  });

  it('mock reports no-access and none modes', async () => {
    mock.setMode('no-access');
    const a = await client().state();
    assert.equal(a.kind === 'state' && a.state.state, 'no-access');
    mock.setMode('none');
    const b = await client().state();
    assert.equal(b.kind === 'state' && b.state.state, 'none');
    mock.setMode('normal');
  });

  it('CORS preflight is still answered (header clients)', async () => {
    const r = await fetch(mock.url + '/v1/state', { method: 'OPTIONS' });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.match(r.headers.get('access-control-allow-headers') ?? '', /X-Bridge-Token/i);
  });

  it('bad command is rejected with an error result', async () => {
    const r = await client().command('explode' as never);
    assert.deepEqual(r, { kind: 'error', status: 400 });
  });

  it('every request the client sent was a CORS simple request (no preflight)', () => {
    assert.ok(seen.length > 10);
    for (const s of seen) assertSimpleRequest(s.init);
    assert.ok(seen.some((s) => s.init?.method === 'POST'));
  });
});

describe('bridge client simple-mode wire format', () => {
  it('GET carries since and t in the query and no headers', () => {
    const { path, init } = buildRequest({ path: '/v1/state', query: { since: '7' } }, 'a b&c');
    assert.equal(path, '/v1/state?since=7&t=a+b%26c');
    assert.deepEqual(init, { method: 'GET' });
  });

  it('POST /v1/command is text/plain JSON with cmd and t', () => {
    const { path, init } = buildRequest({ path: '/v1/command', query: {}, body: { cmd: 'next' } }, 'tok');
    assert.equal(path, '/v1/command');
    assert.deepEqual(init, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"cmd":"next","t":"tok"}' });
  });

  it('state sends since and t, no X-Bridge-Token', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const spy = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return new Response(null, { status: 304 });
    };
    const c = createBridgeClient({ baseUrl: 'http://h', timeoutMs: 100, getToken: () => 'tok', fetchImpl: spy });
    assert.deepEqual(await c.state(7), { kind: 'unchanged' });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, 'http://h/v1/state?since=7&t=tok');
    assert.equal(seen[0].init?.headers, undefined);
  });
});

describe('bridge client failure paths', () => {
  it('helper not running: reason helper-down, health false', async () => {
    const c = createBridgeClient({ baseUrl: 'http://127.0.0.1:9', timeoutMs: 1000, getToken: () => 'x' });
    const s = await c.state();
    assert.equal(s.kind === 'unreachable' && s.reason, 'helper-down');
    const k = await c.command('next');
    assert.equal(k.kind === 'unreachable' && k.reason, 'helper-down');
    assert.equal(await c.health(), false);
  });

  it('health works but the token call fails at the network level: reason blocked', async () => {
    const mock = await startMockHelper({ token: 'tok', port: 0, log: null });
    try {
      const blockTokenCalls: FetchLike = (url, init) =>
        url.includes('/v1/health') ? fetch(url, init) : Promise.reject(new TypeError('Failed to fetch'));
      const c = createBridgeClient({ baseUrl: mock.url, timeoutMs: 1000, getToken: () => 'tok', fetchImpl: blockTokenCalls });
      assert.deepEqual(await c.state(), { kind: 'unreachable', reason: 'blocked', error: 'TypeError: Failed to fetch' });
      const k = await c.command('toggle');
      assert.equal(k.kind === 'unreachable' && k.reason, 'blocked');
    } finally {
      await mock.close();
    }
  });

  it('timeout gives unreachable with the abort error', async () => {
    const hang = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const c = createBridgeClient({ baseUrl: 'http://x', timeoutMs: 50, getToken: () => 'x', fetchImpl: hang });
    assert.deepEqual(await c.state(), { kind: 'unreachable', reason: 'helper-down', error: 'Error: aborted' });
  });

  it('parseState rejects malformed bodies', () => {
    assert.equal(parseState(null), null);
    assert.equal(parseState({ rev: 1, state: 'dancing' }), null);
    assert.equal(parseState({ state: 'playing' }), null);
    const s = parseState({ rev: 2, state: 'paused', title: 5, pos: -3 });
    assert.deepEqual(s, { rev: 2, playing: false, state: 'paused', pkg: '', title: '', artist: '', album: '', pos: 0, dur: 0 });
  });
});
