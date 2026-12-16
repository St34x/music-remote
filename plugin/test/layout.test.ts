import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, STATE_SYMBOL, formatTime, renderText, truncate, utf8Bytes } from '../src/layout.ts';
import type { View } from '../src/layout.ts';
import { defaultSettings } from '../src/config.ts';

const limits = { maxLineChars: defaultSettings.maxLineChars, maxTextBytes: defaultSettings.maxTextBytes };
const CONTAINER_LIMIT = 999;

describe('layout', () => {
  it('track view: symbol + Music, title, artist, mm:ss / mm:ss', () => {
    const v: View = { kind: 'track', state: 'playing', title: 'Song', artist: 'Band', pos: 83000, dur: 296000 };
    assert.equal(renderText(v, limits), '> Music Remote\nSong\nBand\n01:23 / 04:56');
    const p = renderText({ ...v, state: 'paused' }, limits);
    assert.ok(p.startsWith(`${STATE_SYMBOL.paused} Music Remote\n`));
  });

  it('every error state is shown as text, never blank', () => {
    const cases: [View, string][] = [
      [{ kind: 'helper-down' }, 'Install and start Music Remote Helper (Android) on this phone'],
      [{ kind: 'blocked' }, 'Blocked by app'],
      [{ kind: 'helper-error' }, 'Helper error'],
      [{ kind: 'wrong-token' }, 'Wrong token'],
      [{ kind: 'unpaired' }, 'Open Music Remote on your phone and paste the helper token'],
      [{ kind: 'no-access' }, 'Allow notification access in helper'],
      [{ kind: 'nothing' }, 'Nothing playing'],
      [{ kind: 'connecting' }, MESSAGES.connecting],
    ];
    for (const [view, msg] of cases) {
      const text = renderText(view, limits);
      const [head, ...rest] = text.split('\n');
      assert.equal(head, 'Music Remote');
      assert.equal(rest.join(' '), msg, 'message is complete, only wrapped');
      for (const l of rest) assert.ok(Array.from(l).length <= limits.maxLineChars);
      assert.ok(text.trim().length > 0);
    }
    const narrow = renderText({ kind: 'no-access' }, { ...limits, maxLineChars: 20 });
    assert.equal(narrow, 'Music Remote\nAllow notification\naccess in helper');
  });

  it('long title is truncated with ... to the line limit', () => {
    const title = 'A Much Longer Mock Track Title That Will Not Fit On One Glasses Line';
    const v: View = { kind: 'track', state: 'playing', title, artist: 'x', pos: 0, dur: 1000 };
    const line = renderText(v, limits).split('\n')[1];
    assert.ok(line.endsWith('...'));
    assert.ok(Array.from(line).length <= limits.maxLineChars);
    assert.ok(title.startsWith(line.slice(0, -3)));
  });

  it('truncation never splits a multi-byte character and respects the byte cap', () => {
    const s = 'Ж'.repeat(100) + '😀'.repeat(50);
    for (const maxBytes of [10, 33, 64, 99]) {
      const out = truncate(s, 200, maxBytes);
      assert.ok(utf8Bytes(out) <= maxBytes, `${maxBytes}: ${utf8Bytes(out)}`);
      assert.ok(!out.includes('\uFFFD'));
      assert.equal(Array.from(out.slice(0, -3)).every((c) => c === 'Ж' || c === '😀'), true);
    }
  });

  it('whole text stays within the byte budget and well under the container limit', () => {
    const huge = '😀'.repeat(500);
    const v: View = { kind: 'track', state: 'stopped', title: huge, artist: huge, pos: 1e9, dur: 1e9 };
    const text = renderText(v, limits);
    assert.ok(utf8Bytes(text) <= limits.maxTextBytes);
    assert.ok(utf8Bytes(text) < CONTAINER_LIMIT / 2);
    assert.equal(text.split('\n').length, 4);
  });

  it('time format and clamping', () => {
    assert.equal(formatTime(0), '00:00');
    assert.equal(formatTime(59999), '00:59');
    assert.equal(formatTime(3725000), '62:05');
    assert.equal(formatTime(-5), '00:00');
    const v: View = { kind: 'track', state: 'playing', title: 't', artist: 'a', pos: 500000, dur: 60000 };
    assert.ok(renderText(v, limits).endsWith('01:00 / 01:00'));
    assert.ok(renderText({ ...v, dur: 0 }, limits).endsWith('08:20 / --:--'));
  });

  it('whitespace in titles is collapsed; empty title gets a placeholder', () => {
    assert.equal(truncate('  a \n b\t c ', 50, 100), 'a b c');
    const v: View = { kind: 'track', state: 'paused', title: '', artist: 'a', pos: 0, dur: 0 };
    assert.equal(renderText(v, limits).split('\n')[1], 'Unknown title');
  });
});
