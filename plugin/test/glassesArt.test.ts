import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createGlassesArt } from '../src/glassesArt.ts';
import type { Rgba } from '../src/coverArt.ts';
import { defaultSettings } from '../src/config.ts';

const TOKEN = 'a'.repeat(32);
const img: Rgba = { data: new Uint8ClampedArray(8 * 8 * 4).fill(200), width: 8, height: 8 };

function setup() {
  const urls: string[] = [];
  const waiting = new Map<string, { ok: (v: Rgba) => void; fail: (e: Error) => void }>();
  let changes = 0;
  const art = createGlassesArt({
    baseUrl: 'http://127.0.0.1:28901',
    cover: { ...defaultSettings.glassesArt, side: 20 },
    load: (url) =>
      new Promise<Rgba>((ok, fail) => {
        urls.push(url);
        waiting.set(new URL(url).searchParams.get('a') ?? '', { ok, fail });
      }),
    changed: () => {
      changes += 1;
    },
    log: () => undefined,
    now: () => 0,
  });
  const settle = () => new Promise((r) => setImmediate(r));
  return { art, urls, waiting, changes: () => changes, settle };
}

describe('glasses cover: follows artId', () => {
  it('loads once per artId (token in the URL), converts, then reports the change', async () => {
    const s = setup();
    s.art.update('abc', TOKEN);
    s.art.update('abc', TOKEN);
    assert.equal(s.urls.length, 1);
    assert.match(s.urls[0], /\/v1\/art\?t=a{32}&a=abc$/);
    assert.equal(s.art.current, null, 'nothing before the image arrives');
    s.waiting.get('abc')?.ok(img);
    await s.settle();
    assert.equal(s.art.current?.id, 'abc');
    assert.equal(s.art.current?.data[0], 137, 'a PNG file');
    assert.equal(s.changes(), 1);
  });

  it('keeps the old cover while the next one loads, then swaps it (no gap, no extra redraw)', async () => {
    const s = setup();
    s.art.update('one', TOKEN);
    s.waiting.get('one')?.ok(img);
    await s.settle();
    s.art.update('two', TOKEN);
    assert.equal(s.art.current?.id, 'one');
    s.waiting.get('two')?.ok(img);
    await s.settle();
    assert.equal(s.art.current?.id, 'two');
    assert.equal(s.changes(), 2);
  });

  it('artId null (no art, older helper) drops the cover; a 404 or decode error too, without retrying that artId', async () => {
    const s = setup();
    s.art.update('one', TOKEN);
    s.waiting.get('one')?.ok(img);
    await s.settle();
    s.art.update(null, TOKEN);
    assert.equal(s.art.current, null);
    s.art.update('bad', TOKEN);
    s.waiting.get('bad')?.fail(new Error('HTTP 404'));
    await s.settle();
    assert.equal(s.art.current, null);
    s.art.update('bad', TOKEN);
    assert.equal(s.urls.length, 2, 'the failed artId is not fetched again');
  });

  it('a load that finishes after a newer artId is ignored', async () => {
    const s = setup();
    s.art.update('old', TOKEN);
    s.art.update('new', TOKEN);
    s.waiting.get('old')?.ok(img);
    await s.settle();
    assert.equal(s.art.current, null, 'the stale image is not shown');
    s.waiting.get('new')?.ok(img);
    await s.settle();
    assert.equal(s.art.current?.id, 'new');
  });

  it('a load in flight when the art goes away (artId null) does not bring it back', async () => {
    const s = setup();
    s.art.update('x', TOKEN);
    s.art.update(null, TOKEN);
    s.waiting.get('x')?.ok(img);
    await s.settle();
    assert.equal(s.art.current, null);
  });

  it('no token: nothing is fetched', () => {
    const s = setup();
    s.art.update('abc', '');
    assert.equal(s.urls.length, 0);
  });
});
