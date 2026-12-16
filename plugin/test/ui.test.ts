import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createUi } from '../src/ui.ts';
import type { UiDeps } from '../src/ui.ts';
import { defaultSettings } from '../src/config.ts';
import type { HelperState } from '../src/bridgeClient.ts';
import type { View } from '../src/layout.ts';
import { HOME_INDEX, MENU_ITEMS, menuLine, volumeColumn } from '../src/menu.ts';

const cfg = defaultSettings.menu;

/** Virtual clock: timers run only inside advance(). */
function clock() {
  let now = 1_000_000;
  let seq = 0;
  const tasks = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      seq += 1;
      tasks.set(seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout: (h: unknown) => {
      tasks.delete(h as number);
    },
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...tasks.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        tasks.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await new Promise((r) => setImmediate(r));
      }
      now = end;
      await new Promise((r) => setImmediate(r));
    },
  };
}

const helper: HelperState = {
  rev: 1, playing: true, state: 'playing', pkg: 'p', title: 'Song', artist: 'Artist', album: '', pos: 10000, dur: 200000,
  vol: 6, volMax: 15,
};
const track = (pos = 10000): View => ({ kind: 'track', state: 'playing', title: 'Song', artist: 'Artist', pos, dur: 200000 });

function setup(opts: { sendOk?: boolean } = {}) {
  const c = clock();
  const sent: [string, string][] = [];
  const seeks: [number, string][] = [];
  const logs: string[] = [];
  let polls = 0;
  let exits = 0;
  const deps: UiDeps = {
    settings: cfg,
    timers: c,
    date: () => new Date(2026, 11, 14, 9, 5),
    send: async (cmd, src) => {
      sent.push([cmd, src]);
      return opts.sendOk ?? true;
    },
    seek: async (ms, src) => {
      seeks.push([ms, src]);
      return true;
    },
    pollNow: () => {
      polls += 1;
    },
    exit: () => {
      exits += 1;
    },
    changed: () => undefined,
    log: (t) => logs.push(t),
  };
  const ui = createUi(deps);
  ui.onView(track(), helper);
  return { ui, c, sent, seeks, logs, polls: () => polls, exits: () => exits, cmds: () => sent.map(([cmd]) => cmd) };
}

/** Tap, then let the tap lock run out. */
async function tap(s: ReturnType<typeof setup>, input = 'click/ring sys:0') {
  s.ui.onGesture('click', input);
  await s.c.advance(cfg.tapLockMs);
}

describe('tap menu: reveal, layout, choosing', () => {
  it('idle shows no menu; the first tap reveals it with play/pause highlighted and sends nothing', async () => {
    const s = setup();
    assert.equal(s.ui.screen().menu, null);
    await tap(s);
    assert.equal(MENU_ITEMS[HOME_INDEX], 'playpause');
    assert.equal(s.ui.screen().menu, '  |◁\u3000◁◁\u3000■\u3000▷▷\u3000▷|\u3000\u3000vol: △  ▽\u3000\u3000─');
    assert.deepEqual(s.sent, []);
  });

  it('items are in the reference order; settings (captions) is not offered', () => {
    assert.deepEqual([...MENU_ITEMS], ['prev', 'seekback', 'playpause', 'seekfwd', 'next', 'volup', 'voldown', 'minimize']);
  });

  it('swipe down moves right, swipe up moves left, clamped at both ends without wrapping', async () => {
    const s = setup();
    await tap(s);
    for (let i = 0; i < 10; i++) {
      s.ui.onGesture('swipe-down');
      await s.c.advance(cfg.swipeThrottleMs);
    }
    assert.equal(s.ui.screen().menu, menuLine(MENU_ITEMS.length - 1, false, true));
    assert.ok(s.ui.screen().menu?.endsWith('━'));
    for (let i = 0; i < 10; i++) {
      s.ui.onGesture('swipe-up');
      await s.c.advance(cfg.swipeThrottleMs);
    }
    assert.equal(s.ui.screen().menu, menuLine(0, false, true));
    assert.ok(s.ui.screen().menu?.startsWith('  |◀'));
    assert.deepEqual(s.sent, []);
  });

  it('swipes closer than the throttle count once', async () => {
    const s = setup();
    await tap(s);
    s.ui.onGesture('swipe-down');
    await s.c.advance(cfg.swipeThrottleMs - 1);
    s.ui.onGesture('swipe-down');
    assert.equal(s.ui.screen().menu, menuLine(HOME_INDEX + 1, false, true));
  });

  it('with the menu hidden, swipes and long press do nothing (no direct playback gestures)', async () => {
    const s = setup();
    for (const g of ['swipe-up', 'swipe-down', 'long-press', 'other'] as const) {
      s.ui.onGesture(g);
      await s.c.advance(cfg.tapLockMs);
    }
    assert.deepEqual(s.sent, []);
    assert.deepEqual(s.seeks, []);
    assert.equal(s.ui.screen().menu, null);
    assert.equal(s.exits(), 0);
  });

  it('a tap while nothing is playing is ignored', async () => {
    const s = setup();
    s.ui.onView({ kind: 'nothing' }, { ...helper, state: 'none', title: '' });
    await tap(s);
    assert.equal(s.ui.screen().menu, null);
    assert.ok(s.logs.includes('tap skipped: no track'));
  });
});

describe('tap menu: running items', () => {
  it('each item sends its command with the gesture as source; play/pause sends toggle', async () => {
    const want: Record<string, string> = { prev: 'prev', playpause: 'toggle', next: 'next', volup: 'volup', voldown: 'voldown' };
    for (const [item, cmd] of Object.entries(want)) {
      const s = setup();
      await tap(s);
      const target = MENU_ITEMS.indexOf(item as never);
      for (let i = HOME_INDEX; i !== target; i += Math.sign(target - HOME_INDEX)) {
        s.ui.onGesture(target > HOME_INDEX ? 'swipe-down' : 'swipe-up');
        await s.c.advance(cfg.swipeThrottleMs);
      }
      await tap(s, 'click/glasses-right sys:0');
      assert.deepEqual(s.sent, [[cmd, `menu ${item} <- click/glasses-right sys:0`]], item);
    }
  });

  it('the chosen item blinks hollow for the press flash, then is filled again', async () => {
    const s = setup();
    await tap(s);
    s.ui.onGesture('click');
    assert.equal(s.ui.screen().menu, menuLine(HOME_INDEX, true, true));
    assert.ok(s.ui.screen().menu?.includes('□'));
    await s.c.advance(cfg.pressFlashMs);
    assert.ok(s.ui.screen().menu?.includes('■'));
  });

  it('a second tap inside the tap lock is ignored', async () => {
    const s = setup();
    await tap(s);
    s.ui.onGesture('click');
    await s.c.advance(cfg.tapLockMs - 1);
    s.ui.onGesture('click');
    await s.c.advance(1);
    assert.deepEqual(s.cmds(), ['toggle']);
  });

  it('seek items move by the seek step (10 s), backwards and forwards', async () => {
    const s = setup();
    await tap(s);
    s.ui.onGesture('swipe-up');
    await tap(s);
    s.ui.onGesture('swipe-down');
    await s.c.advance(cfg.swipeThrottleMs);
    s.ui.onGesture('swipe-down');
    await tap(s);
    assert.deepEqual(s.seeks.map(([ms]) => ms), [-10000, 10000]);
    assert.deepEqual(s.sent, []);
  });

  it('the menu hides after 5 s without input; each input restarts that time', async () => {
    const s = setup();
    await tap(s);
    await s.c.advance(cfg.autoHideMs - cfg.tapLockMs - 100);
    s.ui.onGesture('swipe-down');
    await s.c.advance(cfg.autoHideMs - 1);
    assert.notEqual(s.ui.screen().menu, null);
    await s.c.advance(1);
    assert.equal(s.ui.screen().menu, null);
    await tap(s);
    assert.equal(s.ui.screen().menu, menuLine(HOME_INDEX, false, true), 'a new reveal starts on play/pause');
  });
});

describe('tap menu: double tap', () => {
  it('from the idle screen (its first tap reveals the menu) a double tap exits', async () => {
    const s = setup();
    s.ui.onGesture('click');
    await s.c.advance(200);
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 1);
    assert.deepEqual(s.sent, []);
  });

  it('on an open menu a double tap exits and runs no menu item', async () => {
    const s = setup();
    await tap(s);
    s.ui.onGesture('swipe-down');
    await s.c.advance(cfg.swipeThrottleMs);
    await s.c.advance(1000);
    s.ui.onGesture('double-click', 'double-click/ring sys:3');
    await s.c.advance(1000);
    assert.equal(s.exits(), 1);
    assert.deepEqual(s.sent, []);
    assert.deepEqual(s.seeks, []);
  });

  it('on the plain track screen (menu hidden) a double tap exits', async () => {
    const s = setup();
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 1);
    assert.deepEqual(s.sent, []);
  });

  it('on a status screen with no track a double tap still exits', () => {
    const s = setup();
    s.ui.onView({ kind: 'helper-down' }, null);
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 1);
  });

  it('in minimal mode a double tap exits (it no longer wakes the menu)', async () => {
    const s = setup();
    await toMinimal(s);
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 1);
    assert.equal(s.ui.screen().menu, null);
    assert.equal(s.ui.screen().info, '00:10 / 03:20');
  });

  it('a second double tap within 1 s is ignored', async () => {
    const s = setup();
    s.ui.onGesture('double-click');
    await s.c.advance(cfg.doubleTapLockMs - 1);
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 1);
    await s.c.advance(1);
    s.ui.onGesture('double-click');
    assert.equal(s.exits(), 2);
  });
});

async function toMinimal(s: ReturnType<typeof setup>) {
  await tap(s);
  for (let i = HOME_INDEX; i < MENU_ITEMS.length - 1; i++) {
    s.ui.onGesture('swipe-down');
    await s.c.advance(cfg.swipeThrottleMs);
  }
  await tap(s);
}

describe('minimal mode and volume', () => {
  it('minimize hides the menu and shows only the play time; the clock stays', async () => {
    const s = setup();
    await toMinimal(s);
    const sc = s.ui.screen();
    assert.equal(sc.menu, null);
    assert.equal(sc.info, '00:10 / 03:20');
    assert.equal(sc.clock, '09:05');
    assert.deepEqual(s.sent, []);
  });

  it('a track without length shows a blinking LIVE mark', async () => {
    const s = setup();
    await toMinimal(s);
    s.ui.onView({ ...track(), dur: 0 } as View, { ...helper, dur: 0 });
    const a = s.ui.screen().info;
    s.ui.tick();
    const b = s.ui.screen().info;
    assert.deepEqual(new Set([a, b]), new Set(['● LIVE', '○ LIVE']));
  });

  it('in minimal a swipe opens the volume column, further swipes step the volume, 3 s idle closes it', async () => {
    const s = setup();
    await toMinimal(s);
    const polls0 = s.polls();
    s.ui.onGesture('swipe-up');
    await s.c.advance(0);
    let sc = s.ui.screen();
    assert.equal(sc.volume, volumeColumn(6, 15, 9));
    assert.equal(sc.clock, null, 'the clock gives way to the volume column');
    assert.equal(s.polls(), polls0 + 1);
    assert.deepEqual(s.sent, [], 'the opening swipe only shows the column');
    await s.c.advance(cfg.swipeThrottleMs);
    s.ui.onGesture('swipe-up', 'swipe-up/ring sys:1');
    await s.c.advance(0);
    assert.deepEqual(s.sent, [['volup', 'volume volup <- swipe-up/ring sys:1']]);
    assert.equal(s.polls(), polls0 + 2);
    await s.c.advance(cfg.volumeRepollMs);
    assert.equal(s.polls(), polls0 + 3);
    await s.c.advance(cfg.swipeThrottleMs - cfg.volumeRepollMs);
    s.ui.onGesture('swipe-down');
    await s.c.advance(0);
    assert.deepEqual(s.cmds(), ['volup', 'voldown']);
    await s.c.advance(cfg.volumeIdleMs);
    sc = s.ui.screen();
    assert.equal(sc.volume, null);
    assert.equal(sc.info, '00:10 / 03:20');
  });

  it('a failed volume step is not re-polled', async () => {
    const s = setup({ sendOk: false });
    await toMinimal(s);
    s.ui.onGesture('swipe-up');
    await s.c.advance(cfg.swipeThrottleMs);
    const p = s.polls();
    s.ui.onGesture('swipe-up');
    await s.c.advance(cfg.volumeRepollMs);
    assert.equal(s.polls(), p);
  });

  it('without volume from the helper (older helper) a swipe opens nothing', async () => {
    const s = setup();
    s.ui.onView(track(), { ...helper, vol: 0, volMax: 0 });
    await toMinimal(s);
    s.ui.onGesture('swipe-up');
    assert.equal(s.ui.screen().volume, null);
    assert.ok(s.logs.includes('volume control not offered'));
  });

  it('a single tap wakes minimal mode: full screen with the menu on play/pause', async () => {
    const s = setup();
    await toMinimal(s);
    await s.c.advance(cfg.tapLockMs);
    s.ui.onGesture('click');
    const sc = s.ui.screen();
    assert.equal(sc.info, null);
    assert.equal(sc.volume, null);
    assert.equal(sc.menu, menuLine(HOME_INDEX, false, true));
    assert.equal(s.exits(), 0);
  });

  it('a single tap also wakes minimal mode while the volume column is open', async () => {
    const s = setup();
    await toMinimal(s);
    s.ui.onGesture('swipe-down');
    assert.notEqual(s.ui.screen().volume, null);
    await s.c.advance(cfg.tapLockMs);
    s.ui.onGesture('click');
    const sc = s.ui.screen();
    assert.equal(sc.volume, null);
    assert.equal(sc.menu, menuLine(HOME_INDEX, false, true));
  });

  it('10 s without input on the track screen goes minimal by itself', async () => {
    const s = setup();
    s.ui.tick();
    await tap(s);
    for (let i = 0; i < 10; i++) {
      await s.c.advance(1000);
      s.ui.tick();
    }
    assert.equal(s.ui.screen().info, '00:10 / 03:20');
    assert.equal(s.ui.screen().menu, null);
  });

  it('a new track shows the full screen for 10 s in minimal mode', async () => {
    const s = setup();
    await toMinimal(s);
    s.ui.onView(track(0), { ...helper, title: 'Next song' });
    assert.equal(s.ui.screen().info, null);
    await s.c.advance(cfg.trackPeekMs);
    assert.equal(s.ui.screen().info, '00:00 / 03:20');
  });
});

describe('leaving the track screen', () => {
  it('nothing playing for 5 s drops the menu and minimal mode; a shorter gap keeps them', async () => {
    const s = setup();
    await tap(s);
    s.ui.onView({ kind: 'nothing' }, { ...helper, state: 'none', title: '' });
    assert.equal(s.ui.screen().menu, null, 'hidden while nothing plays');
    s.ui.onView(track(), helper);
    assert.notEqual(s.ui.screen().menu, null, 'back within the grace: menu still there');
    s.ui.onView({ kind: 'nothing' }, { ...helper, state: 'none', title: '' });
    await s.c.advance(cfg.noneGraceMs);
    s.ui.onView({ kind: 'nothing' }, { ...helper, state: 'none', title: '' });
    s.ui.onView(track(), helper);
    assert.equal(s.ui.screen().menu, null);
  });

  it('an unreachable helper drops the menu at once', async () => {
    const s = setup();
    await tap(s);
    s.ui.onView({ kind: 'helper-down' }, helper);
    s.ui.onView(track(), helper);
    assert.equal(s.ui.screen().menu, null);
  });

  it('the clock shows on the track and status screens, not while connecting or with nothing playing', () => {
    const s = setup();
    assert.equal(s.ui.screen().clock, '09:05');
    s.ui.onView({ kind: 'helper-down' }, null);
    assert.equal(s.ui.screen().clock, '09:05');
    s.ui.onView({ kind: 'connecting' }, null);
    assert.equal(s.ui.screen().clock, null);
    s.ui.onView({ kind: 'nothing' }, null);
    assert.equal(s.ui.screen().clock, null);
  });
});

describe('album cover flag', () => {
  it('on the track screen with and without the menu; never on the minimal screen (also not in its track peek) or a status text', async () => {
    const s = setup();
    assert.equal(s.ui.screen().art, true);
    const m = setup();
    await tap(m);
    assert.notEqual(m.ui.screen().menu, null);
    assert.equal(m.ui.screen().art, true, 'menu open: the cover stays');
    await toMinimal(s);
    assert.equal(s.ui.screen().art, false);
    s.ui.onView(track(0), { ...helper, title: 'Next song' });
    assert.equal(s.ui.screen().info, null, 'the track peek shows the full text');
    assert.equal(s.ui.screen().art, false, 'but no cover: the minimal layout stays as it is');
    for (const kind of ['helper-down', 'connecting', 'nothing', 'no-access'] as const) {
      const t = setup();
      t.ui.onView({ kind }, null);
      assert.equal(t.ui.screen().art, false, kind);
    }
  });
});
