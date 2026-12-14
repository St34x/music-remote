import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createBridgeClient } from '../src/bridgeClient.ts';
import type { HelperState } from '../src/bridgeClient.ts';
import { deriveView } from '../src/controller.ts';
import type { Link } from '../src/controller.ts';
import { summaryText } from '../src/diagPage.ts';
import { ICON_PATHS } from '../src/iconPaths.ts';
import { pageGeometry } from '../src/nowPlaying.ts';
import { currentRoute } from '../src/phonePage.ts';
import { controlLogText, createArtLoader, HINTS, isTokenShape, runControl, TOKEN_MASK, tokenForm, tryOpen } from '../src/phoneLogic.ts';
import type { ControlId } from '../src/phoneLogic.ts';
import { appName, artistLine, CARDS, connectionText, phoneModel, progressValueText, timeText } from '../src/phoneView.ts';
import type { ModelInput } from '../src/phoneView.ts';
import { digitRows, filledCells, iconSvg, meterSvg, progressCells, progressSvg, runsPath } from '../src/pixel.ts';
import { startMockHelper } from '../../tools/mock-helper.mjs';

const TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BASE = 'http://127.0.0.1:28901';

function helper(over: Partial<HelperState> = {}): HelperState {
  return {
    rev: 1, playing: true, state: 'playing', pkg: 'com.google.android.apps.youtube.music', title: 'Night Drive',
    artist: 'Aurora Lane', album: 'Neon Coast', pos: 84000, dur: 215000, vol: 7, volMax: 15, artId: 'abc123abc123', ...over,
  };
}

function model(link: Link, s: HelperState | null, over: Partial<ModelInput> = {}) {
  return phoneModel({ link, view: deriveView(link, s, 0), state: s, unreachableMs: 5000, optimisticPlaying: null, seekBlocked: false, ...over });
}

describe('phone page: view-state mapping', () => {
  it('playing: Connected chip, art, meta Playing with the app name, all controls on, centre = pause', () => {
    const m = model('ok', helper());
    assert.equal(m.kind, 'playing');
    assert.deepEqual(m.chip, { tone: 'ok', text: 'Connected' });
    assert.equal(m.card, null);
    assert.equal(m.showArt, true);
    assert.deepEqual(m.meta, { app: 'YouTube Music', word: 'Playing' });
    assert.equal(m.title, 'Night Drive');
    assert.equal(m.sub, 'Aurora Lane · Neon Coast');
    assert.deepEqual(m.transport, { enabled: true, seekEnabled: true, playing: true });
    assert.deepEqual(m.volume, { enabled: true, vol: 7, volMax: 15 });
    assert.deepEqual(m.progress, { pos: 84000, dur: 215000, enabled: true });
  });

  it('paused and stopped: meta Paused, controls on, centre = play', () => {
    for (const state of ['paused', 'stopped'] as const) {
      const m = model('ok', helper({ state, playing: false }));
      assert.equal(m.kind, 'paused', state);
      assert.equal(m.meta?.word, 'Paused');
      assert.deepEqual(m.transport, { enabled: true, seekEnabled: true, playing: false });
    }
  });

  it('nothing playing: placeholder, texts, transport off and times unknown, volume stays on', () => {
    const m = model('ok', helper({ state: 'none', playing: false, title: '', artist: '', album: '', pkg: '', artId: null, vol: 4 }));
    assert.equal(m.kind, 'nothing');
    assert.deepEqual(m.chip, { tone: 'ok', text: 'Connected' });
    assert.equal(m.showArt, false);
    assert.equal(m.card, null);
    assert.equal(m.title, 'Nothing playing');
    assert.equal(m.sub, 'Start music in any app on this phone');
    assert.equal(m.transport.enabled, false);
    assert.equal(m.progress.enabled, false);
    assert.deepEqual(m.volume, { enabled: true, vol: 4, volMax: 15 });
  });

  it('helper not found (helper-down, blocked, other HTTP status): crit chip, card A, everything off', () => {
    for (const link of ['helper-down', 'blocked', 'helper-error'] as const) {
      const m = model(link, helper());
      assert.equal(m.kind, 'helper-not-found', link);
      assert.deepEqual(m.chip, { tone: 'crit', text: 'Helper not found' });
      assert.equal(m.card, 'helper');
      assert.equal(m.title, 'Not connected');
      assert.equal(m.titleMuted, true);
      assert.equal(m.sub, 'Checking again every 5 s');
      assert.equal(m.transport.enabled, false);
      assert.equal(m.volume.enabled, false);
      assert.equal(m.meta, null);
    }
    assert.deepEqual(CARDS.helper.buttons, ['check', 'settings']);
    assert.equal(CARDS.helper.heading, "Can't reach the helper");
  });

  it('first run (no token): warn chip "Not paired", card B with the three steps and Open Settings', () => {
    const m = model('unpaired', null);
    assert.equal(m.kind, 'first-run');
    assert.deepEqual(m.chip, { tone: 'warn', text: 'Not paired' });
    assert.equal(m.card, 'pair');
    assert.equal(m.title, 'Not paired yet');
    assert.equal(m.sub, 'Your music will show up here');
    assert.equal(m.transport.enabled, false);
    assert.deepEqual(CARDS.pair.steps, ['Install Music Remote Helper', 'Open it and copy the token', 'Paste the token in Settings']);
    assert.deepEqual(CARDS.pair.buttons, ['settings']);
  });

  it('token rejected (401): crit chip, card A with the token texts', () => {
    const m = model('unauthorized', null);
    assert.equal(m.kind, 'token-rejected');
    assert.deepEqual(m.chip, { tone: 'crit', text: 'Token rejected' });
    assert.equal(m.card, 'rejected');
    assert.equal(CARDS.rejected.heading, 'The helper refused the token');
    assert.equal(CARDS.rejected.body, 'Copy the Pairing token again in the helper app.');
    assert.equal(m.transport.enabled, false);
  });

  it('no notification access: warn chip, card A with one Check now button', () => {
    const m = model('ok', helper({ state: 'no-access', playing: false, title: '', artist: '', artId: null, vol: 0, volMax: 0 }));
    assert.equal(m.kind, 'no-access');
    assert.deepEqual(m.chip, { tone: 'warn', text: 'Helper needs access' });
    assert.equal(m.card, 'access');
    assert.deepEqual(CARDS.access.buttons, ['check']);
    assert.equal(m.title, 'Not connected');
  });

  it('checking (first poll after open): muted chip; keeps the last content when there is one', () => {
    const empty = model('connecting', null);
    assert.equal(empty.kind, 'checking');
    assert.deepEqual(empty.chip, { tone: 'muted', text: 'Checking…' });
    assert.equal(empty.card, null);
    assert.equal(empty.transport.enabled, false);
    const kept = model('connecting', helper());
    assert.equal(kept.chip.text, 'Checking…');
    assert.equal(kept.title, 'Night Drive');
  });

  it('optimistic play/pause flips the glyph at once; cannot-seek turns only the seek buttons off', () => {
    assert.equal(model('ok', helper(), { optimisticPlaying: false }).transport.playing, false);
    assert.equal(model('ok', helper({ state: 'paused', playing: false }), { optimisticPlaying: true }).transport.playing, true);
    assert.deepEqual(model('ok', helper(), { seekBlocked: true }).transport, { enabled: true, seekEnabled: false, playing: true });
  });

  it('the layout never changes slots: every state has a title line, progress and volume entries', () => {
    const states = [model('ok', helper()), model('unpaired', null), model('helper-down', null), model('unauthorized', null), model('connecting', null)];
    for (const m of states) assert.ok('progress' in m && 'volume' in m && typeof m.title === 'string');
  });

  it('Settings connection card texts per state', () => {
    assert.deepEqual(connectionText('playing'), { tone: 'ok', title: 'Connected', sub: 'Music Remote Helper on this phone' });
    assert.deepEqual(connectionText('first-run'), { tone: 'warn', title: 'Not paired', sub: 'Paste the token from the helper app' });
    assert.deepEqual(connectionText('token-rejected'), { tone: 'crit', title: 'Token rejected', sub: 'The helper did not accept this token' });
    assert.deepEqual(connectionText('helper-not-found'), { tone: 'crit', title: 'Helper not found', sub: 'Open the helper app on this phone' });
    assert.deepEqual(connectionText('no-access'), { tone: 'warn', title: 'Helper needs access', sub: 'Allow notification access in the helper' });
  });
});

describe('phone page: texts', () => {
  it('app name: known packages, else the last segment capitalised, empty stays empty', () => {
    assert.equal(appName('com.spotify.music'), 'Spotify');
    assert.equal(appName('org.videolan.vlc'), 'VLC');
    assert.equal(appName('mock.player'), 'Player');
    assert.equal(appName(''), '');
  });

  it('times m:ss, h:mm:ss from an hour, -:-- when the duration is unknown; spoken value text', () => {
    assert.equal(timeText(84000, 215000), '1:24');
    assert.equal(timeText(3_723_000, 4_000_000), '1:02:03');
    assert.equal(timeText(5000, 0), '-:--');
    assert.equal(progressValueText(84000, 215000), '1 minute 24 seconds of 3 minutes 35 seconds');
    assert.equal(progressValueText(1000, 61000), '1 second of 1 minute 1 second');
  });

  it('artist · album, either part may be missing', () => {
    assert.equal(artistLine('A', 'B'), 'A · B');
    assert.equal(artistLine('A', ''), 'A');
    assert.equal(artistLine('', ''), '');
  });

  it('routes: #/, #/settings, #/diagnostics; anything else is the main page', () => {
    assert.equal(currentRoute(''), '/');
    assert.equal(currentRoute('#/settings'), '/settings');
    assert.equal(currentRoute('#/diagnostics'), '/diagnostics');
    assert.equal(currentRoute('#/nope'), '/');
  });

  it('geometry: 296 content width and art at 360 x 780; art shrinks on short screens, never under 160', () => {
    assert.deepEqual(pageGeometry(360, 780), { cw: 296, art: 296 });
    assert.deepEqual(pageGeometry(600, 900), { cw: 420, art: 420 });
    assert.deepEqual(pageGeometry(360, 600), { cw: 296, art: 212 });
    assert.deepEqual(pageGeometry(360, 400), { cw: 296, art: 160 });
  });

  it('diagnostics summary row', () => {
    assert.equal(summaryText({ failed: 0, total: 3 }), 'All 3 checks passed');
    assert.equal(summaryText({ failed: 2, total: 9 }), '2 of 9 checks failed');
  });
});

describe('phone page: album art', () => {
  it('loads only when artId changes; null -> placeholder; the same id never reloads', () => {
    const art = createArtLoader(BASE);
    assert.deepEqual(art.next(null, TOKEN), { kind: 'keep' }, 'placeholder is the start state');
    assert.deepEqual(art.next('aaaaaaaaaaa1', TOKEN), { kind: 'load', url: `${BASE}/v1/art?t=${TOKEN}&a=aaaaaaaaaaa1` });
    for (let i = 0; i < 5; i++) assert.deepEqual(art.next('aaaaaaaaaaa1', TOKEN), { kind: 'keep' }, 'every poll/tick with the same id');
    assert.deepEqual(art.next('bbbbbbbbbbb2', TOKEN).kind, 'load');
    assert.deepEqual(art.next(null, TOKEN), { kind: 'placeholder' });
    assert.deepEqual(art.next(null, TOKEN), { kind: 'keep' });
  });

  it('an image error or 404 shows the placeholder and does not retry the same id', () => {
    const art = createArtLoader(BASE);
    art.next('aaaaaaaaaaa1', TOKEN);
    assert.deepEqual(art.failed('aaaaaaaaaaa1'), { kind: 'placeholder' });
    assert.deepEqual(art.next('aaaaaaaaaaa1', TOKEN), { kind: 'keep' });
    assert.deepEqual(art.failed('stale'), { kind: 'keep' }, 'a late error of an older image is ignored');
    assert.equal(art.next('ccccccccccc3', TOKEN).kind, 'load');
  });

  it('mock helper: artId per track, /v1/art serves the PNG of the current track, 404 no-art without one', async () => {
    const mock = await startMockHelper({ token: TOKEN, port: 0, log: null });
    try {
      const c = createBridgeClient({ baseUrl: mock.url, timeoutMs: 2000, getToken: () => TOKEN });
      const ids: (string | null)[] = [];
      for (let i = 0; i < 3; i++) {
        const r = await c.state();
        assert.equal(r.kind, 'state');
        const id = r.kind === 'state' ? r.state.artId : null;
        ids.push(id);
        const res = await fetch(`${mock.url}/v1/art?t=${TOKEN}&a=${id}`);
        if (id) {
          assert.equal(res.status, 200);
          assert.equal(res.headers.get('content-type'), 'image/png');
          const bytes = new Uint8Array(await res.arrayBuffer());
          assert.deepEqual([...bytes.slice(1, 4)], [80, 78, 71], 'PNG signature');
        } else {
          assert.equal(res.status, 404);
          assert.deepEqual(await res.json(), { ok: false, error: 'no-art' });
        }
        await c.command('next');
      }
      assert.match(ids[0] ?? '', /^[0-9a-f]{12}$/);
      assert.notEqual(ids[0], ids[1], 'a new track with other art has another id');
      assert.equal(ids[2], null, 'the third mock track has no art');
      assert.equal((await fetch(`${mock.url}/v1/art`)).status, 401, 'token required');
      mock.setMode('none');
      const none = await c.state();
      assert.equal(none.kind === 'state' ? none.state.artId : 'x', null);
    } finally {
      await mock.close();
    }
  });
});

describe('phone page: controls send the existing POST /v1/command actions', () => {
  const EXPECTED: Record<ControlId, Record<string, unknown>> = {
    prev: { cmd: 'prev', src: 'phone prev', t: TOKEN },
    seekBack: { cmd: 'seek', by: -10000, src: 'phone seekBack', t: TOKEN },
    toggle: { cmd: 'toggle', src: 'phone toggle', t: TOKEN },
    seekFwd: { cmd: 'seek', by: 10000, src: 'phone seekFwd', t: TOKEN },
    next: { cmd: 'next', src: 'phone next', t: TOKEN },
    volDown: { cmd: 'voldown', src: 'phone volDown', t: TOKEN },
    volUp: { cmd: 'volup', src: 'phone volUp', t: TOKEN },
  };

  it('each button -> one text/plain POST to /v1/command with the right body', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const spy = async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return new Response('{"ok":true}', { status: 200 });
    };
    const c = createBridgeClient({ baseUrl: BASE, timeoutMs: 100, getToken: () => TOKEN, fetchImpl: spy });
    for (const [id, body] of Object.entries(EXPECTED)) {
      seen.length = 0;
      assert.deepEqual(await runControl(id as ControlId, c, 10), { kind: 'ok' });
      assert.equal(seen.length, 1, id);
      assert.equal(seen[0].url, `${BASE}/v1/command`);
      assert.equal(seen[0].init?.method, 'POST');
      assert.deepEqual(seen[0].init?.headers, { 'Content-Type': 'text/plain' });
      assert.deepEqual(JSON.parse(String(seen[0].init?.body)), body, id);
    }
  });

  it('against the mock: toggle pauses, next changes the track, volume steps, seek moves', async () => {
    const mock = await startMockHelper({ token: TOKEN, port: 0, log: null });
    try {
      const c = createBridgeClient({ baseUrl: mock.url, timeoutMs: 2000, getToken: () => TOKEN });
      const st = async () => {
        const r = await c.state();
        assert.equal(r.kind, 'state');
        return (r as { state: HelperState }).state;
      };
      const s0 = await st();
      await runControl('toggle', c, 10);
      assert.equal((await st()).state, 'paused');
      await runControl('volUp', c, 10);
      assert.equal((await st()).vol, s0.vol + 1);
      await runControl('seekFwd', c, 10);
      assert.ok((await st()).pos >= 10000);
      await runControl('next', c, 10);
      assert.notEqual((await st()).title, s0.title);
    } finally {
      await mock.close();
    }
  });

  it('event log texts carry the outcome and never the token', () => {
    assert.equal(controlLogText('seekBack', { kind: 'ok' }, 10), 'seek -10 s: ok');
    assert.equal(controlLogText('volUp', { kind: 'ok' }, 10), 'volume up: ok');
    assert.equal(controlLogText('seekFwd', { kind: 'refused', error: 'cannot-seek' }, 10), 'seek +10 s: cannot-seek');
    assert.equal(controlLogText('toggle', { kind: 'unauthorized' }, 10), 'command toggle: unauthorized');
  });
});

describe('phone page: token form', () => {
  const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

  it('saved token is masked as 20 bullets whatever its length; Show reveals; empty shows the placeholder', () => {
    assert.equal(TOKEN_MASK, '••••••••••••••••••••');
    const f = tokenForm(TOKEN, TOKEN, false, false);
    assert.equal(f.display, 'mask');
    assert.equal(f.showButton, 'Show');
    assert.equal(tokenForm(TOKEN, TOKEN, true, false).display, 'plain');
    assert.equal(tokenForm(TOKEN, TOKEN, true, false).showButton, 'Hide');
    const empty = tokenForm('', '', false, false);
    assert.equal(empty.display, 'placeholder');
    assert.equal(empty.showButton, null);
    assert.equal(empty.hint, 'empty');
    assert.equal(HINTS.empty, 'In the helper app, tap Copy under Pairing token.');
  });

  it('Save: only for 32 hex characters (after trimming) that differ from the saved token', () => {
    assert.equal(tokenForm(TOKEN, TOKEN, false, false).saveEnabled, false, 'unchanged');
    assert.equal(tokenForm(` ${OTHER}\n`, TOKEN, false, false).saveEnabled, true);
    assert.equal(tokenForm('xyz', TOKEN, false, false).saveEnabled, false, 'not a token');
    assert.equal(tokenForm(`${OTHER}0`, '', false, false).saveEnabled, false, '33 characters');
    assert.equal(isTokenShape('0123456789abcdefABCDEF0123456789'), true);
    assert.equal(isTokenShape('g123456789abcdef0123456789abcdef'), false);
    const saved = tokenForm(TOKEN, TOKEN, false, false);
    assert.equal(saved.hint, 'saved');
    assert.equal(HINTS.saved, 'Saved. It stays on this phone only.');
  });

  it('401: the saved token field is in error with the "Wrong token" hint; a new value clears it', () => {
    const f = tokenForm(TOKEN, TOKEN, false, true);
    assert.equal(f.error, true);
    assert.equal(f.hint, 'error');
    assert.equal(HINTS.error, 'Wrong token. Copy it again from the helper.');
    assert.equal(f.display, 'mask', 'still masked');
    const edited = tokenForm(OTHER, TOKEN, false, true);
    assert.equal(edited.error, false);
    assert.equal(edited.saveEnabled, true);
  });

  it('download link: a blocked window.open (null or throw) is reported, so the copy fallback runs', () => {
    assert.equal(tryOpen(() => ({}), 'u'), true);
    assert.equal(tryOpen(() => null, 'u'), false);
    assert.equal(
      tryOpen(() => {
        throw new Error('blocked');
      }, 'u'),
      false,
    );
  });
});

describe('phone page: pixel icons and graphics', () => {
  const iconDir = new URL('../design/icons/', import.meta.url);

  it('the icon module equals the icon SVGs in design/icons (21 icons, same paths)', () => {
    const files = readdirSync(iconDir).filter((f) => f.endsWith('.svg')).sort();
    assert.equal(files.length, 21);
    assert.deepEqual(Object.keys(ICON_PATHS).sort(), files.map((f) => f.replace('.svg', '')));
    for (const f of files) {
      const d = /<path d="([^"]+)"/.exec(readFileSync(new URL(f, iconDir), 'utf8'))?.[1];
      assert.equal(ICON_PATHS[f.replace('.svg', '') as keyof typeof ICON_PATHS], d, f);
    }
  });

  it('icons render crisp: crispEdges, whole device pixels per cell, decorative for screen readers', () => {
    const s = iconSvg('play', 32, 3);
    assert.match(s, /shape-rendering="crispEdges"/);
    assert.match(s, /aria-hidden="true"/);
    assert.match(s, /width="32" height="32"/);
    assert.match(iconSvg('play', 24, 2.625), /width="18.286" height="18.286"/, '63 px box -> 3 px cells -> 48 px = 18.29 CSS');
    assert.ok(!/http/.test(s), 'no namespace URL in the bundle');
  });

  it('progress: 37 cells at 296, filled = round(pos / dur * n)', () => {
    assert.equal(progressCells(296), 37);
    assert.equal(filledCells(84000, 215000, 37), 14);
    assert.equal(filledCells(5000, 0, 37), 0);
    assert.equal(filledCells(999999, 1000, 37), 37);
    const svg = progressSvg(37, 14);
    assert.equal((svg.match(/h6v6h-6z/g) ?? []).length, 37);
    assert.match(svg, /width="296" height="6"/);
  });

  it('volume meter: volMax bars, heights 6 + i, first vol filled; empty when volMax is 0', () => {
    const svg = meterSvg(7, 15);
    assert.equal((svg.match(/h4v/g) ?? []).length, 15);
    assert.match(svg, /class="on" d="M0 14h4v6h-4z/);
    assert.match(svg, /width="116" height="20"/);
    assert.equal(meterSvg(3, 0), '');
  });

  it('pixel digits: 5 x 7 glyphs with one empty column between characters', () => {
    const rows = digitRows('1:24');
    assert.equal(rows.length, 7);
    assert.equal(rows[0].length, 5 + 1 + 1 + 1 + 5 + 1 + 5);
    assert.equal(runsPath(['0110', '1001'], '1'), 'M1 0h2v1h-2zM0 1h1v1h-1zM3 1h1v1h-1z');
  });
});

describe('phone page: no extra polling', () => {
  const src = ['phonePage.ts', 'nowPlaying.ts', 'settingsPage.ts', 'diagPage.ts', 'phoneLogic.ts']
    .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'))
    .join('\n');

  it('the phone page never calls fetch or the state endpoint itself; it reuses the controller poll', () => {
    assert.ok(!/\bfetch\(/.test(src));
    assert.ok(!/\/v1\/state/.test(src));
    assert.ok(!/console\.(log|info|warn|error)/.test(src), 'nothing is logged to the console');
  });
});
