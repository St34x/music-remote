// Tap menu, minimal screen and volume column: the gesture state machine of the glasses screen.
// Behaviour parity with the community Now Playing plugin; our own code. No SDK, no DOM; time and
// timers are injected.
import type { Command, HelperState } from './bridgeClient.ts';
import { compactMiddle } from './compact.ts';
import type { Mid } from './compact.ts';
import type { MenuSettings } from './config.ts';
import type { Timers } from './controller.ts';
import type { Gesture } from './gestures.ts';
import type { View } from './layout.ts';
import { HOME_INDEX, MENU_ITEMS, clockText, menuLine, minimalText, volumeColumn } from './menu.ts';
import type { MenuItem } from './menu.ts';

/** What the glasses show besides our own info text; null = that part is not on the page. */
export type Screen = {
  /** Replaces the info text (minimal mode), else null = the normal track/status text. */
  info: string | null;
  menu: string | null;
  clock: string | null;
  volume: string | null;
  /** Compact screen: the "Artist – Title" line (blank text while the track peek shows the full screen). */
  mid: Mid | null;
};

export type UiDeps = {
  settings: MenuSettings;
  timers: Pick<Timers, 'now' | 'setTimeout' | 'clearTimeout'>;
  /** Wall clock for the HH:MM corner clock. */
  date: () => Date;
  /** true when the helper accepted it. `src` names the input for the helper's activity log. */
  send: (cmd: Command, src: string) => Promise<boolean>;
  seek: (byMs: number, src: string) => Promise<boolean>;
  pollNow: () => void;
  exit: () => void;
  /** The screen may have changed: redraw. */
  changed: () => void;
  log: (text: string) => void;
};

const COMMAND_OF: Partial<Record<MenuItem, Command>> = {
  prev: 'prev',
  playpause: 'toggle',
  next: 'next',
  volup: 'volup',
  voldown: 'voldown',
};

export function createUi(deps: UiDeps) {
  const cfg = deps.settings;
  const t = deps.timers;
  let view: View = { kind: 'connecting' };
  let helper: HelperState | null = null;
  let cursor = HOME_INDEX;
  let menuOpen = false;
  let minimal = false;
  let volumeOpen = false;
  let pressedUntil = 0;
  let peekUntil = 0;
  let lastTrackKey = '';
  let noneSince = 0;
  let tapLockUntil = 0;
  let doubleLockUntil = 0;
  let lastSwipe = -Infinity;
  let lastTap = -Infinity;
  let revealedAt = -Infinity;
  let lastInput = 0;
  let idleArmed = false;
  let blinkOn = true;
  let from = '';
  let hideTimer: unknown = null;
  let volumeTimer: unknown = null;

  const nowPlaying = (): boolean => view.kind === 'track';
  const menuActive = (): boolean => nowPlaying() && menuOpen;
  const minimalShown = (): boolean => minimal && peekUntil <= t.now() && nowPlaying();
  const hasVolume = (): boolean => (helper?.volMax ?? 0) > 0;
  const volumeShown = (): boolean => volumeOpen && hasVolume() && !menuOpen && minimalShown();
  const later = (fn: () => void, ms: number): unknown => t.setTimeout(fn, ms);
  const stop = (h: unknown): null => {
    if (h !== null) t.clearTimeout(h);
    return null;
  };

  function armHide(): void {
    hideTimer = stop(hideTimer);
    hideTimer = later(() => {
      hideTimer = null;
      menuOpen = false;
      deps.log('menu hidden (idle)');
      deps.changed();
    }, cfg.autoHideMs);
  }

  function armVolume(): void {
    volumeTimer = stop(volumeTimer);
    volumeTimer = later(() => {
      volumeTimer = null;
      volumeOpen = false;
      deps.log('volume closed (idle)');
      deps.changed();
    }, cfg.volumeIdleMs);
  }

  function closeVolume(): void {
    volumeTimer = stop(volumeTimer);
    volumeOpen = false;
  }

  function setMinimal(on: boolean): void {
    minimal = on;
    peekUntil = 0;
    closeVolume();
  }

  function reveal(now: number): void {
    cursor = HOME_INDEX;
    menuOpen = true;
    revealedAt = now;
    armHide();
    deps.log('menu shown');
    deps.changed();
  }

  function enterMinimal(why: string): void {
    hideTimer = stop(hideTimer);
    menuOpen = false;
    setMinimal(true);
    deps.log(`minimal (${why})`);
    deps.changed();
  }

  function seekBy(dir: number, times: number, src: string): void {
    const ms = dir * times * cfg.seekStepSec * 1000;
    void deps.seek(ms, src).then((ok) => {
      deps.log(`seek ${ms} ms: ${ok ? 'ok' : 'failed'}`);
      deps.changed();
    });
  }

  function volumeStep(cmd: 'volup' | 'voldown'): void {
    void deps.send(cmd, `volume ${cmd} <- ${from}`).then((ok) => {
      deps.log(`${cmd}: ${ok ? 'ok' : 'failed'}`);
      if (!ok) return;
      deps.pollNow();
      later(deps.pollNow, cfg.volumeRepollMs);
    });
  }

  /** Single tap on a visible menu: run the highlighted item once. */
  function runItem(now: number): void {
    const item = MENU_ITEMS[cursor];
    if (item === 'minimize') return enterMinimal('menu');
    pressedUntil = now + cfg.pressFlashMs;
    armHide();
    deps.changed();
    later(deps.changed, cfg.pressRedrawMs);
    if (item === 'seekback' || item === 'seekfwd') return seekBy(item === 'seekfwd' ? 1 : -1, 1, `menu ${item} <- ${from}`);
    const cmd = COMMAND_OF[item] as Command;
    void deps.send(cmd, `menu ${item} <- ${from}`).then((ok) => {
      deps.log(`${item}: ${ok ? 'ok' : 'failed'}`);
      deps.changed();
    });
  }

  /** Double tap on a visible menu: repeat the item; once if a single tap just ran it, else twice. */
  async function repeatItem(now: number): Promise<void> {
    const item = MENU_ITEMS[cursor];
    if (item === 'minimize') return enterMinimal('menu, double tap');
    lastInput = now;
    const times = now - lastTap < cfg.repeatWindowMs ? 1 : 2;
    armHide();
    if (item === 'seekback' || item === 'seekfwd') return seekBy(item === 'seekfwd' ? 1 : -1, times, `menu ${item} x${times} <- ${from}`);
    const cmd = COMMAND_OF[item] as Command;
    deps.log(`repeat ${item} x${times}`);
    for (let i = 0; i < times; i++) {
      await deps.send(cmd, `menu ${item} x${times} <- ${from}`);
      if (i < times - 1) await new Promise<void>((r) => later(r, cfg.repeatGapMs));
    }
    deps.changed();
  }

  function tap(now: number): void {
    if (now < tapLockUntil) return deps.log('tap ignored (locked)');
    if (!nowPlaying()) return deps.log('tap skipped: no track');
    tapLockUntil = now + cfg.tapLockMs;
    lastTap = now;
    lastInput = now;
    if (!menuOpen) return reveal(now);
    runItem(now);
  }

  function swipe(dir: number, now: number): void {
    if (!menuActive() || now - lastSwipe < cfg.swipeThrottleMs) return;
    lastSwipe = now;
    lastInput = now;
    cursor = Math.max(0, Math.min(MENU_ITEMS.length - 1, cursor + dir));
    armHide();
    deps.log(`cursor -> ${MENU_ITEMS[cursor]}`);
    deps.changed();
  }

  function doubleTap(now: number): void {
    if (now < doubleLockUntil) return;
    doubleLockUntil = now + cfg.doubleTapLockMs;
    if (minimal) {
      setMinimal(false);
      lastInput = now;
      return reveal(now);
    }
    if (menuActive() && now - revealedAt >= cfg.revealGuardMs) {
      void repeatItem(now);
      return;
    }
    deps.log('double tap: exit');
    deps.exit();
  }

  /** Minimal mode: a tap opens the volume column; with it open, swipes step the volume. */
  function minimalGesture(g: Gesture, now: number): void {
    if (volumeOpen && !(hasVolume() && minimalShown())) {
      closeVolume();
      deps.changed();
    }
    if (g === 'click') {
      if (now < tapLockUntil) return;
      tapLockUntil = now + cfg.tapLockMs;
      lastInput = now;
      if (volumeOpen) return armVolume();
      if (!minimalShown() || !hasVolume()) return deps.log('volume control not offered');
      volumeOpen = true;
      armVolume();
      deps.changed();
      deps.pollNow();
      return;
    }
    if (!volumeOpen || (g !== 'swipe-up' && g !== 'swipe-down') || now - lastSwipe < cfg.swipeThrottleMs) return;
    lastSwipe = now;
    lastInput = now;
    armVolume();
    volumeStep(g === 'swipe-up' ? 'volup' : 'voldown');
  }

  return {
    /** `input` names the gesture (e.g. "click/ring sys:0"); it goes to the helper log with each command. */
    onGesture(g: Gesture, input = ''): void {
      from = input;
      const now = t.now();
      if (g === 'double-click') return doubleTap(now);
      if (minimal) return minimalGesture(g, now);
      if (g === 'click') tap(now);
      else if (g === 'swipe-up') swipe(-1, now);
      else if (g === 'swipe-down') swipe(1, now);
    },

    /** Every render of the controller: the current view and the last helper state. */
    onView(v: View, s: HelperState | null): void {
      const now = t.now();
      view = v;
      helper = s;
      const key = s && s.state !== 'none' && s.title ? `${s.pkg}\n${s.title}` : '';
      if (key) {
        if (minimal && !volumeOpen && lastTrackKey && key !== lastTrackKey) peekUntil = now + cfg.trackPeekMs;
        lastTrackKey = key;
      }
      if (v.kind !== 'nothing') noneSince = 0;
      else if (noneSince === 0) noneSince = now;
      const grace = v.kind === 'nothing' && now - noneSince < cfg.noneGraceMs;
      if (!nowPlaying() && !grace && (menuOpen || minimal || volumeOpen)) {
        hideTimer = stop(hideTimer);
        menuOpen = false;
        setMinimal(false);
      }
      deps.changed();
    },

    /** Once a second: auto-minimal after the idle time, LIVE blink. */
    tick(): void {
      const now = t.now();
      if (!nowPlaying()) idleArmed = false;
      else if (!idleArmed) {
        idleArmed = true;
        lastInput = now;
      } else if (!minimal && cfg.autoMinimal && now - lastInput >= cfg.autoMinimalIdleMs) enterMinimal('idle');
      blinkOn = !blinkOn;
      if (minimalShown()) deps.changed();
    },

    screen(): Screen {
      const now = t.now();
      const playing = view.kind === 'track' && view.state === 'playing';
      const volume = volumeShown();
      const clockOn = view.kind !== 'connecting' && view.kind !== 'nothing' && !volume;
      const compact = minimal && view.kind === 'track' ? view : null;
      const time = compact ? minimalText(compact.pos, compact.dur, blinkOn) : '';
      return {
        info: minimalShown() && view.kind === 'track' ? time : null,
        menu: menuActive() && !minimal ? menuLine(cursor, now < pressedUntil, playing) : null,
        clock: clockOn ? clockText(deps.date()) : null,
        volume: volume && helper ? volumeColumn(helper.vol, helper.volMax, cfg.volumeRows) : null,
        mid: compact
          ? compactMiddle({ time, tubeOpen: volume, artist: compact.artist, title: compact.title, show: minimalShown() })
          : null,
      };
    },
  };
}

export type Ui = ReturnType<typeof createUi>;
