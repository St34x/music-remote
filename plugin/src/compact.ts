// Compact (minimal) screen, middle part: one line "Artist – Title" between the elapsed/total time
// (left) and the clock (right). Pure: no SDK, no DOM. The line is cut with an ellipsis to the free
// width; it must never touch the time or the clock, and stays left of the volume tube while that is
// open. No marquee: the text changes only when title, artist or the time layout class changes.

export const ELLIPSIS = '…';
/** Joins artist and title: space, en dash (U+2013), space. */
export const SEPARATOR = ' – ';
/** Shown when artist and title are both empty. */
export const NO_TITLE = '—';

/** Left padding of the info container that shows the time (pageLayout: padding 6). */
export const TIME_PAD = 6;
/** Clear space between the time text and the middle line, and between the line and the next part. */
export const GAP = 16;
export const MARGIN = 8;
/** Left edge of the clock container (pageLayout `mrClock`). */
export const CLOCK_X = 504;
/** Left edge of the whole volume tube group (the `vol:` label, pageLayout id 10). */
export const TUBE_X = 487;

// --- Text width estimate -------------------------------------------------------------------
// The glasses font is not documented. The repo's preview (render.py) stands in DejaVu Sans at
// 24 px, and the 70 px clock container holds "00:00" (69 px in that font), so it is close. The
// table below is the DejaVu Sans 24 px advance of each ASCII glyph (U+0020..U+007E) times 1.1,
// rounded up: a 10 % safety margin because the real advances are unknown. Digits are all equal,
// so the time text has a fixed width per format (mm:ss, h:mm:ss, LIVE).
const ASCII_WIDTHS = [
  9, 11, 13, 23, 17, 26, 21, 8, 11, 11, 14, 23, 9, 10, 9, 9, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 9, 9, 23, 23, 23, 15, 27, 19,
  19, 19, 21, 17, 16, 21, 20, 8, 8, 18, 15, 23, 20, 21, 16, 21, 19, 17, 17, 20, 19, 27, 19, 17, 19, 11, 9, 11, 23, 14, 14, 17, 17,
  15, 17, 17, 10, 17, 17, 8, 8, 16, 8, 26, 17, 17, 17, 17, 11, 14, 11, 17, 16, 22, 16, 16, 14, 17, 9, 17, 23,
];
/** Other known glyphs (same rule: DejaVu Sans 24 px x 1.1, rounded up). */
const KNOWN: Record<string, number> = {
  '–': 14, '—': 27, '…': 27, '●': 24, '○': 24, '’': 9, '‘': 9, '“': 14, '”': 14, '·': 9,
};
const FALLBACK = 30;
const WIDE = 27; // CJK, full-width: one em (the menu's U+3000 is one em wide)
const EMOJI = 32;

const isMark = (c: number): boolean => c >= 0x300 && c <= 0x36f;
const isWide = (c: number): boolean =>
  (c >= 0x1100 && c <= 0x11ff) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
  (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) ||
  (c >= 0xffe0 && c <= 0xffe6) || c >= 0x20000;

function glyphWidth(ch: string): number {
  const c = ch.codePointAt(0) as number;
  if (c >= 0x20 && c <= 0x7e) return ASCII_WIDTHS[c - 0x20];
  const known = KNOWN[ch];
  if (known !== undefined) return known;
  if (isMark(c)) return 0;
  if (c >= 0xa0 && c <= 0x24f) return 27;
  if (c >= 0x370 && c <= 0x3ff) return 23;
  if (c >= 0x400 && c <= 0x4ff) return ch === ch.toLowerCase() ? 25 : 29;
  if (isWide(c)) return WIDE;
  if (c >= 0x1f000) return EMOJI;
  return FALLBACK;
}

/** Estimated pixel width of `text` on the glasses (an over-estimate, see above). */
export function textWidth(text: string): number {
  let w = 0;
  for (const ch of text.normalize('NFD')) w += glyphWidth(ch);
  return w;
}

/** Collapse whitespace and line breaks: the middle part is one line. */
const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** "Artist – Title"; the artist or the title alone when the other is empty; "—" when both are. */
export function trackLine(artist: string, title: string): string {
  const a = clean(artist);
  const t = clean(title);
  if (a && t) return `${a}${SEPARATOR}${t}`;
  return a || t || NO_TITLE;
}

/** Longest prefix of `text` (cut between characters, never inside an accent) + "…" within `maxWidth`. */
export function fitText(text: string, maxWidth: number): string {
  if (textWidth(text) <= maxWidth) return text;
  const room = maxWidth - textWidth(ELLIPSIS);
  let out = '';
  let used = 0;
  for (const [unit] of text.matchAll(/\P{M}\p{M}*/gu)) {
    const w = textWidth(unit);
    if (used + w > room) break;
    out += unit;
    used += w;
  }
  out = out.trimEnd();
  return out === '' && room < 0 ? '' : out + ELLIPSIS;
}

export type Mid = { x: number; w: number; text: string };

export type MidInput = {
  /** The time text on the left (elapsed / total, or LIVE): the middle starts after it. */
  time: string;
  /** Volume tube open: the middle ends left of the whole tube group, not at the clock. */
  tubeOpen: boolean;
  artist: string;
  title: string;
  /** false = the full screen is peeking (new track): the container stays, its text is blank. */
  show: boolean;
};

/** Container x/width and text of the middle line. x is a multiple of 4 and depends only on the time format. */
export function compactMiddle(i: MidInput): Mid {
  const x = Math.ceil((TIME_PAD + textWidth(i.time) + GAP) / 4) * 4;
  const right = (i.tubeOpen ? TUBE_X : CLOCK_X) - MARGIN;
  const w = Math.max(0, right - x);
  return { x, w, text: i.show ? fitText(trackLine(i.artist, i.title), w) : '' };
}
