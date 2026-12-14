import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeClient, parseState } from '../src/bridgeClient.ts';
import { startMockHelper } from '../../tools/mock-helper.mjs';

const TOKEN = 'test-token-0123456789abcdef';

describe('bridge client against the mock helper', () => {
  let mock: { url: string; close(): Promise<void>; setMode(m: string): void };
  let token = TOKEN;
  const client = () => createBridgeClient({ baseUrl: mock.url, timeoutMs: 2000, getToken: () => token });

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

  it('CORS preflight is answered', async () => {
    const r = await fetch(mock.url + '/v1/state', { method: 'OPTIONS' });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.match(r.headers.get('access-control-allow-headers') ?? '', /X-Bridge-Token/i);
  });

  it('bad command is rejected with an error result', async () => {
    const r = await client().command('explode' as never);
    assert.deepEqual(r, { kind: 'error', status: 400 });
  });
});

describe('bridge client failure paths', () => {
  it('unreachable helper gives unreachable, health false', async () => {
    const c = createBridgeClient({ baseUrl: 'http://127.0.0.1:9', timeoutMs: 1000, getToken: () => 'x' });
    assert.equal((await c.state()).kind, 'unreachable');
    assert.equal((await c.command('next')).kind, 'unreachable');
    assert.equal(await c.health(), false);
  });

  it('timeout gives unreachable', async () => {
    const hang = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    const c = createBridgeClient({ baseUrl: 'http://x', timeoutMs: 50, getToken: () => 'x', fetchImpl: hang });
    assert.deepEqual(await c.state(), { kind: 'unreachable', error: 'aborted' });
  });

  it('sends the token header and since parameter', async () => {
    const seen: { url: string; token?: string }[] = [];
    const spy = async (url: string, init?: RequestInit) => {
      seen.push({ url, token: (init?.headers as Record<string, string>)['X-Bridge-Token'] });
      return new Response(null, { status: 304 });
    };
    const c = createBridgeClient({ baseUrl: 'http://h', timeoutMs: 100, getToken: () => 'tok', fetchImpl: spy });
    assert.deepEqual(await c.state(7), { kind: 'unchanged' });
    assert.deepEqual(seen, [{ url: 'http://h/v1/state?since=7', token: 'tok' }]);
  });

  it('parseState rejects malformed bodies', () => {
    assert.equal(parseState(null), null);
    assert.equal(parseState({ rev: 1, state: 'dancing' }), null);
    assert.equal(parseState({ state: 'playing' }), null);
    const s = parseState({ rev: 2, state: 'paused', title: 5, pos: -3 });
    assert.deepEqual(s, { rev: 2, playing: false, state: 'paused', pkg: '', title: '', artist: '', album: '', pos: 0, dur: 0 });
  });
});
