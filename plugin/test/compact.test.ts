import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StartUpPageCreateResult } from '@evenrealities/even_hub_sdk';
import {
  CLOCK_X, ELLIPSIS, MARGIN, NO_TITLE, TIME_PAD, TUBE_X, compactMiddle, fitText, textWidth, trackLine,
} from '../src/compact.ts';
import { defaultSettings } from '../src/config.ts';
import type { HelperState } from '../src/bridgeClient.ts';
import { createGlassesPage } from '../src/glassesPage.ts';
import type { PageBridge } from '../src/glassesPage.ts';
import type { View } from '../src/layout.ts';
import { changedTexts, containersFor, layoutKey } from '../src/pageLayout.ts';
import type { ContainerSpec, PageModel } from '../src/pageLayout.ts';
import { minimalText } from '../src/menu.ts';
import { createUi } from '../src/ui.ts';

const cfg = defaultSettings.menu;
const SAMPLE = { artist: 'Queen', title: 'Bohemian Rhapsody - Remastered 2011' };

describe('compact line text', () => {
  it('Artist – Title with an en dash; one side alone when the other is empty; — when both are', () => {
    assert.equal(trackLine('Queen', 'Bohemian Rhapsody'), 'Queen – Bohemian Rhapsody');
    assert.equal(trackLine('Queen', 'Bohemian Rhapsody').charCodeAt(6), 0x2013);
    assert.equal(trackLine('', 'Bohemian Rhapsody'), 'Bohemian Rhapsody');
    assert.equal(trackLine('Queen', ''), 'Queen');
    assert.equal(trackLine('', ''), NO_TITLE);
    assert.equal(trackLine('  ', '\n'), NO_TITLE);
  });

  it('whitespace and line breaks inside the names become single spaces (one line only)', () => {
    assert.equal(trackLine('A\nB', ' C \t D '), 'A B – C D');
  });

  it('text that fits is unchanged; longer text is cut to the width and ends with …', () => {
    assert.equal(fitText('Queen – Song', 400), 'Queen – Song');
    const cut = fitText('Queen – Bohemian Rhapsody - Remastered 2011', 200);
    assert.ok(cut.endsWith(ELLIPSIS));
    assert.ok(textWidth(cut) <= 200, `${textWidth(cut)} px`);
    assert.ok(cut.startsWith('Queen – B'));
    assert.ok(!/\s…$/.test(cut), 'no space before the ellipsis');
    // one more character would not have fit
    const body = cut.slice(0, -1);
    const next = 'Queen – Bohemian Rhapsody - Remastered 2011'.slice(body.length, body.length + 1);
    assert.ok(textWidth(body + next + ELLIPSIS) > 200 || next === ' ');
  });

  it('a width too small for anything gives an empty or ellipsis-only line, never overflows', () => {
    assert.equal(fitText('Queen', 10), '');
    assert.equal(fitText('Queen', 30), ELLIPSIS);
  });

  it('width estimate: digits are equal, wide scripts and accents are accounted for', () => {
    assert.equal(textWidth('0000'), textWidth('1234'));
    assert.equal(textWidth('é'), textWidth('e'), 'accent adds no width');
    assert.ok(textWidth('日本語') >= 3 * 24);
    assert.ok(textWidth('Привет') >= 6 * 17);
    assert.ok(textWidth('WWWW') > textWidth('iiii'));
  });
});

describe('compact middle geometry', () => {
  const time = '00:10 / 03:20';

  it('starts after the time with a gap, ends before the clock with a margin', () => {
    const m = compactMiddle({ time, tubeOpen: false, ...SAMPLE, show: true });
    assert.ok(m.x >= TIME_PAD + textWidth(time) + 16);
    assert.equal(m.x % 4, 0);
    assert.equal(m.x + m.w, CLOCK_X - MARGIN);
    assert.ok(textWidth(m.text) <= m.w);
  });

  it('with the volume tube open it is shorter and stays left of the whole tube group', () => {
    const open = compactMiddle({ time, tubeOpen: true, ...SAMPLE, show: true });
    const shut = compactMiddle({ time, tubeOpen: false, ...SAMPLE, show: true });
    assert.equal(open.x, shut.x);
    assert.ok(open.w < shut.w);
    assert.ok(open.x + open.w + MARGIN <= TUBE_X);
    assert.ok(textWidth(open.text) <= open.w);
  });

  it('the tube group really starts at TUBE_X and the clock at CLOCK_X (page layout)', () => {
    const c = containersFor({ info: 'x', menu: null, clock: 'c', volume: 'v' });
    const left = (name: string) => c.find((x) => x.containerName === name)?.xPosition;
    assert.equal(left('mrClock'), CLOCK_X);
    assert.equal(Math.min(...['mrVolBox', 'mrVolBar', 'mrVolText'].map((n) => left(n) as number)), TUBE_X);
  });

  it('the hours format (h:mm:ss) and LIVE move the start, never the end', () => {
    const base = compactMiddle({ time, tubeOpen: false, ...SAMPLE, show: true });
    const hours = compactMiddle({ time: '0:01:00 / 1:06:40', tubeOpen: false, ...SAMPLE, show: true });
    const live = compactMiddle({ time: '● LIVE', tubeOpen: false, ...SAMPLE, show: true });
    assert.ok(hours.x > base.x && live.x < base.x);
    for (const m of [base, hours, live]) assert.equal(m.x + m.w, CLOCK_X - MARGIN);
    assert.ok(hours.w >= 150, 'still room for text with the longest time');
    assert.equal(compactMiddle({ time: '○ LIVE', tubeOpen: false, ...SAMPLE, show: true }).x, live.x, 'blink keeps the layout');
  });

  it('whatever the text, it fits the box (long Latin, CJK, Cyrillic, wide letters)', () => {
    const texts = ['W'.repeat(80), 'i'.repeat(400), '日本語のタイトル'.repeat(8), 'Привет мир '.repeat(10), 'ÀÉÎÕÜ'.repeat(20), '😀'.repeat(30)];
    for (const t of texts) {
      for (const tubeOpen of [false, true]) {
        for (const tm of [time, '0:01:00 / 1:06:40', '● LIVE']) {
          const m = compactMiddle({ time: tm, tubeOpen, artist: t, title: t, show: true });
          assert.ok(textWidth(m.text) <= m.w, `${t.slice(0, 6)} ${tm} ${m.text.length}`);
        }
      }
    }
  });

  it('blank text (track peek) keeps the same geometry', () => {
    const a = compactMiddle({ time, tubeOpen: false, ...SAMPLE, show: true });
    const b = compactMiddle({ time, tubeOpen: false, ...SAMPLE, show: false });
    assert.deepEqual([b.x, b.w, b.text], [a.x, a.w, '']);
  });
});

/** Ui driven to the minimal screen with a manual clock (timers never fire; gestures spaced by `now`). */
function minimalUi(over: Partial<View & { kind: 'track' }> = {}, hs: Partial<HelperState> = {}) {
  let now = 1_000_000;
  const helper: HelperState = {
    rev: 1, playing: true, state: 'playing', pkg: 'p', title: SAMPLE.title, artist: SAMPLE.artist, album: '', pos: 10000,
    dur: 200000, vol: 6, volMax: 15, ...hs,
  };
  const view = (): View => ({ kind: 'track', state: 'playing', title: helper.title, artist: helper.artist, pos: helper.pos, dur: helper.dur, ...over });
  const ui = createUi({
    settings: cfg,
    timers: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined },
    date: () => new Date(2026, 11, 14, 9, 5),
    send: async () => true,
    seek: async () => true,
    pollNow: () => undefined,
    exit: () => undefined,
    changed: () => undefined,
    log: () => undefined,
  });
  ui.onView(view(), helper);
  ui.tick();
  now += cfg.autoMinimalIdleMs;
  ui.tick();
  return {
    ui,
    advance: (ms: number) => { now += ms; },
    set: (h: Partial<HelperState>, v: Partial<View & { kind: 'track' }> = {}) => {
      Object.assign(helper, h);
      ui.onView({ ...view(), ...v } as View, helper);
    },
    /** What main.ts hands to the glasses page. */
    model: (): PageModel => {
      const s = ui.screen();
      return { info: s.info ?? 'FULL', menu: s.menu, clock: s.clock, volume: s.volume, mid: s.mid };
    },
    openTube: () => {
      now += cfg.tapLockMs;
      ui.onGesture('swipe-up');
    },
  };
}

type Rect = [number, number, number, number];
const rect = (c: ContainerSpec): Rect => [c.xPosition, c.yPosition, c.width, c.height];
const overlap = (a: Rect, b: Rect): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const by = (cs: ContainerSpec[], name: string) => cs.find((c) => c.containerName === name);

/** Everything on the compact page that carries text, as rectangles; the info container counts only its text. */
function inkRects(m: PageModel): Map<string, Rect> {
  const cs = containersFor(m);
  const out = new Map<string, Rect>();
  for (const c of cs) {
    if (c.containerName === 'mrInput' || c.containerName === 'mrMenuBox') continue;
    out.set(c.containerName, c.containerName === 'mrTrack' ? [TIME_PAD, TIME_PAD, textWidth(m.info), 28] : rect(c));
  }
  return out;
}

/** The new middle line and the time text overlap nothing (the tube's own containers overlap each other by the reference design). */
function assertNoOverlap(m: PageModel): void {
  const rects = [...inkRects(m)];
  for (const [name, r] of rects) {
    if (name !== 'mrMid' && name !== 'mrTrack') continue;
    for (const [other, o] of rects) {
      if (other === name) continue;
      assert.ok(!overlap(r, o), `${name} overlaps ${other}: ${r} / ${o}`);
    }
    assert.ok(r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= 576 && r[1] + r[3] <= 288, `${name} inside the display`);
  }
}

describe('compact screen on the page', () => {
  it('time left, the one-line track in the middle, clock right; no container overlaps', () => {
    const s = minimalUi();
    const m = s.model();
    assert.equal(m.info, '00:10 / 03:20');
    assert.equal(m.clock, '09:05');
    assert.ok(m.mid);
    assert.ok(m.mid.text.startsWith('Queen – Bohemian'));
    assert.ok(m.mid.text.endsWith(ELLIPSIS), 'the long sample is cut');
    assert.ok(!m.mid.text.includes('\n'));
    const cs = containersFor(m);
    const mid = by(cs, 'mrMid') as ContainerSpec;
    assert.deepEqual([mid.containerID, mid.isEventCapture, mid.paddingLength, mid.borderWidth], [6, 0, 0, 0]);
    assert.ok(mid.xPosition >= TIME_PAD + textWidth(m.info) + 16);
    assert.ok(mid.xPosition + mid.width < (by(cs, 'mrClock') as ContainerSpec).xPosition);
    assert.equal(mid.yPosition, 6, 'same row as the time');
    assert.deepEqual(cs.map((c) => c.containerName), ['mrTrack', 'mrClock', 'mrMid', 'mrInput']);
    assertNoOverlap(m);
  });

  it('short names are shown whole', () => {
    const s = minimalUi({}, { artist: 'Abba', title: 'Waterloo' });
    assert.equal(s.model().mid?.text, 'Abba – Waterloo');
  });

  it('empty artist: the title alone; empty title: the artist alone; both empty: —', () => {
    assert.equal(minimalUi({}, { artist: '', title: 'Song' }).model().mid?.text, 'Song');
    assert.equal(minimalUi({}, { artist: 'Queen', title: '' }).model().mid?.text, 'Queen');
    assert.equal(minimalUi({}, { artist: '', title: '' }).model().mid?.text, '—');
  });

  it('LIVE keeps the indicator on the left, the line starts further left, nothing overlaps', () => {
    const s = minimalUi({ dur: 0 }, { dur: 0 });
    const a = s.model();
    s.ui.tick();
    const b = s.model();
    assert.deepEqual(new Set([a.info, b.info]), new Set(['● LIVE', '○ LIVE']));
    assert.deepEqual([a.mid?.x, a.mid?.w], [b.mid?.x, b.mid?.w]);
    assert.equal(layoutKey(a), layoutKey(b), 'the blink never rebuilds');
    assert.deepEqual(changedTexts(containersFor(a), containersFor(b)).map((c) => c.containerName), ['mrTrack']);
    assertNoOverlap(a);
    assertNoOverlap(b);
  });

  it('a track of an hour or more (h:mm:ss) still has room and no overlap', () => {
    const m = minimalUi({ dur: 4_000_000 }, { dur: 4_000_000 }).model();
    assert.equal(m.info, '0:00:10 / 1:06:40');
    assert.ok((m.mid?.w ?? 0) >= 150);
    assertNoOverlap(m);
  });

  it('volume tube open: the clock goes, the line is shorter and stays left of the tube; closing restores it', () => {
    const s = minimalUi();
    const shut = s.model();
    s.openTube();
    const open = s.model();
    assert.equal(open.clock, null);
    assert.ok(open.volume);
    assert.ok(open.mid && shut.mid);
    assert.ok(open.mid.w < shut.mid.w);
    const cs = containersFor(open);
    const left = Math.min(...['mrVolBox', 'mrVolBar', 'mrVolText'].map((n) => (by(cs, n) as ContainerSpec).xPosition));
    assert.ok(open.mid.x + open.mid.w < left);
    assert.ok(textWidth(open.mid.text) <= open.mid.w);
    assert.ok(cs.length <= 8);
    // the tube text containers are what must stay clear of the middle line (the bar glyph box runs to the bottom edge by design)
    for (const n of ['mrVolBox', 'mrVolBar', 'mrVolText']) {
      assert.ok(!overlap(rect(by(cs, 'mrMid') as ContainerSpec), rect(by(cs, n) as ContainerSpec)), n);
    }
    assertNoOverlap(open);
    assert.notEqual(layoutKey(shut), layoutKey(open));
    assert.ok(open.mid.text.length <= shut.mid.text.length);
  });

  it('not compact: no middle line on the full screen or while the menu is open', () => {
    let now = 1_000_000;
    const ui = createUi({
      settings: cfg, timers: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined },
      date: () => new Date(2026, 11, 14, 9, 5), send: async () => true, seek: async () => true,
      pollNow: () => undefined, exit: () => undefined, changed: () => undefined, log: () => undefined,
    });
    const h: HelperState = { rev: 1, playing: true, state: 'playing', pkg: 'p', title: 'T', artist: 'A', album: '', pos: 0, dur: 1000, vol: 1, volMax: 5 };
    ui.onView({ kind: 'track', state: 'playing', title: 'T', artist: 'A', pos: 0, dur: 1000 }, h);
    assert.equal(ui.screen().mid, null);
    now += 1000;
    ui.onGesture('click');
    assert.notEqual(ui.screen().menu, null);
    assert.equal(ui.screen().mid, null);
    const cs = containersFor({ info: 'x', menu: 'm', clock: 'c', volume: null, mid: ui.screen().mid });
    assert.equal(by(cs, 'mrMid'), undefined);
  });

  it('the track peek (new track) shows the full screen: the middle container stays, its text is blank, no rebuild', () => {
    const s = minimalUi();
    const before = s.model();
    s.set({ title: 'Another Song', pkg: 'q' }, { title: 'Another Song' });
    const peek = s.model();
    assert.equal(peek.info, 'FULL');
    assert.equal(peek.mid?.text, '');
    assert.equal(by(containersFor(peek), 'mrMid')?.content, ' ');
    assert.equal(layoutKey(peek), layoutKey(before), 'text updates only');
    s.advance(cfg.trackPeekMs);
    const after = s.model();
    assert.equal(after.info, '00:10 / 03:20');
    assert.ok(after.mid?.text.startsWith('Queen – Another'));
    assert.equal(layoutKey(after), layoutKey(before));
  });

  it('updates only the texts that changed: time tick -> info; new title -> middle; same -> nothing', () => {
    const s = minimalUi({}, { artist: 'Abba', title: 'Waterloo' });
    const a = s.model();
    s.set({ pos: 11000 }, { pos: 11000 });
    const b = s.model();
    assert.deepEqual(changedTexts(containersFor(a), containersFor(b)).map((c) => c.containerName), ['mrTrack']);
    assert.equal(layoutKey(a), layoutKey(b));
    assert.deepEqual(changedTexts(containersFor(b), containersFor(s.model())), []);
    s.set({ title: 'Waterloo' }, { title: 'Waterloo' });
    assert.deepEqual(changedTexts(containersFor(b), containersFor(s.model())), [], 'same title and artist: nothing to send');
    s.set({ artist: 'Freddie' }, { artist: 'Freddie' });
    assert.deepEqual(changedTexts(containersFor(b), containersFor(s.model())).map((c) => c.containerName), ['mrMid']);
  });
});

describe('compact screen on the glasses page (rebuilds and upgrades)', () => {
  function bridge() {
    const calls: string[] = [];
    const b: PageBridge = {
      createStartUpPageContainer: async (p) => {
        calls.push(`create ${p.textObject?.map((t) => t.containerID).join(',')}`);
        return StartUpPageCreateResult.success;
      },
      rebuildPageContainer: async (p) => {
        calls.push(`rebuild ${p.textObject?.map((t) => t.containerID).join(',')}`);
        return true;
      },
      textContainerUpgrade: async (u) => {
        calls.push(`text ${u.containerID}`);
        return true;
      },
    };
    return { b, calls };
  }
  const opts = () => ({
    rebuildSpacingMs: 0, rebuildTimeoutMs: 4000, textTimeoutMs: 3000, now: () => 0,
    sleep: async (ms: number) => { if (ms >= 3000) await new Promise(() => undefined); }, log: () => undefined,
  });

  it('entering compact is one rebuild; time, title, artist and the peek are text upgrades only; the tube is one rebuild', async () => {
    const f = bridge();
    const page = createGlassesPage(f.b, opts());
    const s = minimalUi();
    const full: PageModel = { info: 'FULL', menu: null, clock: '09:05', volume: null };
    await page.show(full);
    await page.show(s.model());
    s.set({ pos: 12000 }, { pos: 12000 });
    await page.show(s.model());
    s.set({ title: 'Other', pkg: 'z' }, { title: 'Other' });
    await page.show(s.model()); // peek
    s.advance(cfg.trackPeekMs);
    await page.show(s.model());
    s.openTube();
    await page.show(s.model());
    assert.deepEqual(f.calls, [
      'create 1,5,4',
      'rebuild 1,5,6,4', // compact in: menu-less page gains the middle container
      'text 1', // time tick
      'text 1', 'text 6', // peek: full info back, middle blank
      'text 1', 'text 6', // peek over
      'rebuild 1,6,8,9,10,4', // tube: clock out, tube in (the clock removal already forced a rebuild)
    ]);
  });
});
