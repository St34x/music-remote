import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProbes, envLines, redact, report, runChecks, verdict } from '../src/diagnostics.ts';
import type { ProbeResult } from '../src/diagnostics.ts';
import { defaultSettings } from '../src/config.ts';
import { startMockHelper } from '../../tools/mock-helper.mjs';

const TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

const env = envLines({
  href: 'https://example.com/plugin/index.html',
  origin: 'https://example.com',
  userAgent: 'Mozilla/5.0 (Linux; Android 17) test',
  secureContext: true,
  pluginVersion: '0.1.1',
  sdkVersion: '0.0.16',
  bridge: true,
  deviceModel: 'g2',
  tokenSet: true,
});

describe('diagnostics', () => {
  it('builds the five checks a-e with the documented requests', () => {
    const p = buildProbes(defaultSettings, TOKEN);
    assert.deepEqual(
      p.map((x) => [x.id, x.url]),
      [
        ['a', 'http://127.0.0.1:28901/v1/health'],
        ['b', 'http://127.0.0.1:28901/v1/state'],
        ['c', `http://127.0.0.1:28901/v1/state?t=${TOKEN}`],
        ['d', 'http://localhost:28901/v1/health'],
        ['e', 'http://127.0.0.1:8766/health'],
      ],
    );
    assert.deepEqual(p[1].init.headers, { 'X-Bridge-Token': TOKEN });
    for (const x of [p[0], p[2], p[3], p[4]]) assert.equal(x.init.headers, undefined, `${x.id} has no headers`);
    for (const x of p) assert.ok(!x.label.includes(TOKEN), `label ${x.id} hides the token`);
  });

  it('runs against the mock: status codes, error names, elapsed ms; never prints the token', async () => {
    const mock = await startMockHelper({ token: TOKEN, port: 0, log: null });
    try {
      const targets = { helperBaseUrl: mock.url, diagAltHostUrl: 'http://127.0.0.1:9', diagMediaBridgeHealthUrl: 'http://127.0.0.1:9/health' };
      let clock = 0;
      const deps = { fetchImpl: (u: string, i?: RequestInit) => fetch(u, i), timeoutMs: 2000, now: () => (clock += 5) };
      const results = await runChecks(buildProbes(targets, TOKEN), deps);
      assert.deepEqual(
        results.map((r) => r.status ?? 'error'),
        [200, 200, 200, 'error', 'error'],
      );
      assert.equal(results[0].body, '{"ok":true,"v":1}');
      assert.equal(results[2].body, undefined, 'state bodies are not shown');
      assert.match(results[3].error ?? '', /^TypeError: /);
      assert.ok(results.every((r) => r.ms === 5));
      const text = report(env, results, TOKEN);
      assert.ok(!text.includes(TOKEN), 'token never printed');
      assert.match(text, /\(a\) GET .*\/v1\/health, no headers -> HTTP 200 \{"ok":true,"v":1\} \[5 ms\]/);
      assert.match(text, /\(c\) GET .*\/v1\/state\?t=<token>, no headers -> HTTP 200 \[5 ms\]/);
      assert.match(text, /\(d\) .* -> TypeError: .* \[5 ms\]/);
      assert.match(text, /plugin 0\.1\.1, SDK 0\.0\.16/);
      assert.match(text, /origin: https:\/\/example\.com/);
    } finally {
      await mock.close();
    }
  });

  it('redacts the raw and the URL-encoded token from any text', () => {
    assert.equal(redact('x a/b y a%2Fb z', 'a/b'), 'x <token> y <token> z');
    assert.equal(redact('nothing', ''), 'nothing');
  });

  it('verdict reads the results', () => {
    const r = (id: string, status?: number): ProbeResult => ({ id, label: id, status, error: status ? undefined : 'TypeError: x', ms: 1 });
    assert.deepEqual(verdict([r('a')]), ['(a) failed: helper not running, or the app blocks every loopback call']);
    assert.match(verdict([r('a', 200), r('c', 200), r('d')]).join('\n'), /token in the query works[\s\S]*whitelist \(or localhost\) is blocked/);
    assert.match(verdict([r('a', 200), r('c', 401)]).join('\n'), /401: wrong token/);
    assert.match(verdict([r('a', 200), r('c')]).join('\n'), /app blocks the token call/);
    assert.match(verdict([r('a', 200), r('d', 200)]).join('\n'), /whitelist not enforced/);
  });
});
