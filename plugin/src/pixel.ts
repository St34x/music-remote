// Pixel graphics of the phone page as SVG strings: icons, pixel digits, progress cells, volume meter,
// the playing indicator and the art placeholder. Pure string builders, no DOM. Every SVG uses
// shape-rendering="crispEdges" (design spec section 9.1: square cells, no anti-aliasing).
import { ICON_PATHS } from './iconPaths.ts';
import type { IconName } from './iconPaths.ts';

// No xmlns: the SVGs are parsed by the HTML parser (innerHTML), which puts them in the SVG namespace
// by itself, and the store build must not carry URL strings outside the network whitelist.

/** Whole device pixels per cell: cellPx = max(1, floor(box * dpr / 16)); returns the CSS size of the 16-cell glyph. */
export function glyphCss(boxCss: number, dpr: number): number {
  const d = dpr > 0 ? dpr : 1;
  const cellPx = Math.max(1, Math.floor((boxCss * d) / 16));
  return (16 * cellPx) / d;
}

function svg(w: number, h: number, viewBox: string, body: string, cls = ''): string {
  const c = cls ? ` class="${cls}"` : '';
  return (
    `<svg${c} width="${round(w)}" height="${round(h)}" viewBox="${viewBox}" ` +
    `shape-rendering="crispEdges" fill="currentColor" aria-hidden="true" focusable="false">${body}</svg>`
  );
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** A pixel icon in a box x box CSS px square (the glyph is centred by the caller's flex box). */
export function iconSvg(name: IconName, boxCss: number, dpr: number): string {
  const s = glyphCss(boxCss, dpr);
  return svg(s, s, '0 0 16 16', `<path d="${ICON_PATHS[name]}"/>`, `ic ic-${name}`);
}

/** Horizontal runs of '#' (or '1') in a cell map as one path. */
export function runsPath(rows: readonly string[], on = '#'): string {
  let d = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== on) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < row.length && row[x] === on) x += 1;
      d += `M${start} ${y}h${x - start}v1h-${x - start}z`;
    }
  });
  return d;
}

/** 5 x 7 digits, ':' 1 x 7, '-' 3 x 7 (design spec 9.2). */
export const DIGITS: Readonly<Record<string, readonly string[]>> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
  '-': ['000', '000', '000', '111', '000', '000', '000'],
};

/** The cell rows of a time text, one empty column between characters. */
export function digitRows(text: string): string[] {
  const rows = ['', '', '', '', '', '', ''];
  [...text].forEach((ch, i) => {
    const g = DIGITS[ch] ?? DIGITS['-'];
    for (let y = 0; y < 7; y++) rows[y] += (i > 0 ? '0' : '') + g[y];
  });
  return rows;
}

/** Pixel digits; one cell = round(dpr * 4 / 3) device px (4 px at 3x, about 10 CSS px high). */
export function digitsSvg(text: string, dpr: number): string {
  const d = dpr > 0 ? dpr : 1;
  const cell = Math.max(1, Math.round((d * 4) / 3)) / d;
  const rows = digitRows(text);
  const w = rows[0].length;
  return svg(w * cell, 7 * cell, `0 0 ${w} 7`, `<path d="${runsPath(rows, '1')}"/>`, 'px-digits');
}

/** Number of progress cells for a content width (spec 2: floor((cw + 2) / 8), 37 at 296). */
export function progressCells(cw: number): number {
  return Math.max(1, Math.floor((cw + 2) / 8));
}

/** Filled cells = round(pos / dur * n); 0 when dur is unknown. */
export function filledCells(pos: number, dur: number, n: number): number {
  if (!(dur > 0)) return 0;
  return Math.max(0, Math.min(n, Math.round((Math.min(pos, dur) / dur) * n)));
}

/** n cells 6 x 6 on a pitch of 8 (first cell at x 1); filled ones carry class "on". */
export function progressSvg(n: number, filled: number): string {
  let on = '';
  let off = '';
  for (let i = 0; i < n; i++) {
    const r = `M${1 + i * 8} 0h6v6h-6z`;
    if (i < filled) on += r;
    else off += r;
  }
  const w = n * 8;
  return svg(w, 6, `0 0 ${w} 6`, `<path class="on" d="${on}"/><path class="off" d="${off}"/>`, 'px-cells');
}

/** volMax bars 4 wide on a pitch of 8, heights 6 + i, bottom-aligned; the first vol bars carry class "on". */
export function meterSvg(vol: number, volMax: number): string {
  const n = Math.max(0, Math.floor(volMax));
  if (n === 0) return '';
  const h = 6 + n - 1;
  let on = '';
  let off = '';
  for (let i = 0; i < n; i++) {
    const bh = 6 + i;
    const r = `M${i * 8} ${h - bh}h4v${bh}h-4z`;
    if (i < vol) on += r;
    else off += r;
  }
  const w = n * 8 - 4;
  return svg(w, h, `0 0 ${w} ${h}`, `<path class="on" d="${on}"/><path class="off" d="${off}"/>`, 'px-meter');
}

/** Playing indicator frames (bar heights in cells, left/middle/right, bottom at row 14). */
export const EQ_FRAMES: readonly (readonly [number, number, number])[] = [
  [8, 11, 5],
  [11, 5, 8],
  [5, 8, 11],
];

export function eqSvg(boxCss: number, dpr: number): string {
  const s = glyphCss(boxCss, dpr);
  const body = EQ_FRAMES.map((f, i) => {
    const d = f.map((h, b) => `M${3 + b * 4} ${14 - h}h2v${h}h-2z`).join('');
    return `<path class="eq${i}" d="${d}"/>`;
  }).join('');
  return svg(s, s, '0 0 16 16', body, 'ic ic-eq');
}

/** Placeholder dot matrix: 2 x 2 dots on a 12 pitch, none in the 128 x 128 centre zone (spec 2.1). */
export function placeholderDots(side: number): string {
  const c = side / 2;
  let d = '';
  for (let y = 12; y < side - 8; y += 12) {
    for (let x = 12; x < side - 8; x += 12) {
      const inZone = x > c - 64 && x < c + 60 && y > c - 64 && y < c + 60;
      if (!inZone) d += `M${x} ${y}h2v2h-2z`;
    }
  }
  return svg(side, side, `0 0 ${side} ${side}`, `<path d="${d}"/>`, 'px-dots');
}
