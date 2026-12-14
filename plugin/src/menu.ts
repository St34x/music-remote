// Pure text for the glasses tap menu, the volume column, the clock and the minimal screen.
// Behaviour parity with the community Now Playing plugin; our own code, no SDK and no DOM.

export const MENU_ITEMS = ['prev', 'seekback', 'playpause', 'seekfwd', 'next', 'volup', 'voldown', 'minimize'] as const;
export type MenuItem = (typeof MENU_ITEMS)[number];

/** Cursor position on every reveal: play/pause. */
export const HOME_INDEX = MENU_ITEMS.indexOf('playpause');

/** [highlighted, not highlighted]. play/pause has its own pair per playing state. */
const GLYPHS: Record<Exclude<MenuItem, 'playpause'>, readonly [string, string]> = {
  prev: ['|◀', '|◁'],
  seekback: ['◀◀', '◁◁'],
  seekfwd: ['▶▶', '▷▷'],
  next: ['▶|', '▷|'],
  volup: ['▲', '△'],
  voldown: ['▼', '▽'],
  minimize: ['━', '─'],
};
const PLAYPAUSE_PLAYING = ['■', '□'] as const;
const PLAYPAUSE_STOPPED = ['▶', '▷'] as const;

/** Ideographic space (U+3000): the separator between menu items and the empty volume row. */
export const WIDE_SPACE = '\u3000';

export function glyph(item: MenuItem, filled: boolean, playing: boolean): string {
  const pair = item === 'playpause' ? (playing ? PLAYPAUSE_PLAYING : PLAYPAUSE_STOPPED) : GLYPHS[item];
  return filled ? pair[0] : pair[1];
}

/** The one menu line; the cursor item is filled unless it is in its pressed flash. */
export function menuLine(cursor: number, pressed: boolean, playing: boolean): string {
  const g = (item: MenuItem): string => glyph(item, MENU_ITEMS[cursor] === item && !pressed, playing);
  const S = WIDE_SPACE;
  const transport = [g('prev'), g('seekback'), g('playpause'), g('seekfwd'), g('next')].join(S);
  return `  ${transport}${S}${S}vol: ${g('volup')}  ${g('voldown')}${S}${S}${g('minimize')}`;
}

/** Vertical volume bar: `rows` lines top to bottom, each full, half or empty (half-row steps). */
export function volumeColumn(vol: number, volMax: number, rows: number): string {
  const max = volMax > 0 ? volMax : 0;
  const level = max > 0 ? Math.round((Math.min(Math.max(vol, 0), max) / max) * rows * 2) : 0;
  const out: string[] = [];
  for (let r = rows; r >= 1; r--) {
    out.push(level >= r * 2 ? '█' : level === r * 2 - 1 ? '▒' : WIDE_SPACE);
  }
  return out.join('\n');
}

const two = (n: number): string => String(n).padStart(2, '0');

/** HH:MM, 24 h. */
export function clockText(d: Date): string {
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** mm:ss, or h:mm:ss when `withHours`. */
export function playTime(ms: number, withHours: boolean): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return withHours ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** Minimal screen: elapsed / total, or a blinking LIVE mark when the track has no length. */
export function minimalText(pos: number, dur: number, blinkOn: boolean): string {
  if (dur <= 0) return `${blinkOn ? '●' : '○'} LIVE`;
  const hours = dur >= 3_600_000;
  return `${playTime(Math.min(Math.max(pos, 0), dur), hours)} / ${playTime(dur, hours)}`;
}
