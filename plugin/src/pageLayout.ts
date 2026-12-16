// Glasses page layout: which text and image containers exist for a screen, where they sit, and the update
// plan (rebuild when the set changes, else only changed texts). Positions and sizes follow the
// community Now Playing plugin; the album cover sits left of the track text. Pure: no SDK, no DOM.

import { fitText } from './compact.ts';
import type { Mid } from './compact.ts';

/** Album cover on the track screen: a square image container left of the track text. */
export type ArtModel = {
  /** The helper's artId; a new id with the same layout means one image send, no rebuild. */
  id: string;
  /** Bytes for `updateImageRawData` (side x side). */
  data: Uint8Array;
  /** Side of the square (px), 20..144 (SDK 0.0.16 image container limits). */
  side: number;
};

export type PageModel = {
  info: string;
  menu: string | null;
  clock: string | null;
  volume: string | null;
  /** Compact screen only: the "Artist – Title" line between the time and the clock. */
  mid?: Mid | null;
  /** Track screen with a finished cover only; null/absent = no image container (layout as without art). */
  art?: ArtModel | null;
};

export type ImageSpec = {
  containerID: number;
  containerName: string;
  xPosition: number;
  yPosition: number;
  width: number;
  height: number;
};

/** Middle line of the compact screen: same row as the time (info padding 6) and the clock. */
export const MID_Y = 6;
export const MID_H = 48;

export type ContainerSpec = {
  containerID: number;
  containerName: string;
  xPosition: number;
  yPosition: number;
  width: number;
  height: number;
  borderWidth: number;
  borderColor: number;
  borderRadius: number;
  paddingLength: number;
  content: string;
  isEventCapture: number;
};

const BORDER_COLOR = 15;
/** Glasses display, px. Every container is kept inside it (store review rule). */
export const DISPLAY_W = 576;
export const DISPLAY_H = 288;
/** The firmware needs some content; a frame or the capture area shows one space. */
const BLANK = ' ';

function box(
  id: number,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  content: string,
  opts: { border?: number; radius?: number; padding?: number; capture?: boolean } = {},
): ContainerSpec {
  return {
    containerID: id,
    containerName: name,
    xPosition: x,
    yPosition: y,
    width: w,
    height: h,
    borderWidth: opts.border ?? 0,
    borderColor: BORDER_COLOR,
    borderRadius: opts.radius ?? 0,
    paddingLength: opts.padding ?? 0,
    content: content === '' ? BLANK : content,
    isEventCapture: opts.capture ? 1 : 0,
  };
}

/** Track text container: right edge and padding (the cover, when shown, takes the left part). */
const TRACK_RIGHT = 533;
const TRACK_H = 200;
const TRACK_PAD = 6;
/** Cover position: on the text padding grid, top left; the menu frame starts at y 155. */
export const ART_X = 6;
export const ART_Y = 6;
/** Space between the cover and the track container (the container's padding adds 6 more). */
export const ART_GAP = 6;
export const ART_ID = 11;
export const ART_NAME = 'mrArt';

/** Each line cut with … to the width the track text has next to the cover. */
function fitLines(text: string, width: number): string {
  return text
    .split('\n')
    .map((l) => fitText(l, width))
    .join('\n');
}

/** The image container of the cover, or null when the page has none. */
export function imageFor(m: PageModel): ImageSpec | null {
  if (!m.art) return null;
  const s = m.art.side;
  return { containerID: ART_ID, containerName: ART_NAME, xPosition: ART_X, yPosition: ART_Y, width: s, height: s };
}

function trackBox(m: PageModel): ContainerSpec {
  if (!m.art) return box(1, 'mrTrack', [0, 0, TRACK_RIGHT, TRACK_H], m.info, { padding: TRACK_PAD });
  const x = ART_X + m.art.side + ART_GAP;
  const w = TRACK_RIGHT - x;
  return box(1, 'mrTrack', [x, 0, w, TRACK_H], fitLines(m.info, w - 2 * TRACK_PAD), { padding: TRACK_PAD });
}

/** Containers for a model, in creation order; only `capture` receives input. */
export function containersFor(m: PageModel): ContainerSpec[] {
  const out = [trackBox(m)];
  if (m.clock !== null) out.push(box(5, 'mrClock', [504, 4, 70, 48], m.clock));
  if (m.mid) out.push(box(6, 'mrMid', [m.mid.x, MID_Y, m.mid.w, MID_H], m.mid.text));
  if (m.menu !== null) {
    out.push(box(2, 'mrMenuBox', [6, 155, 489, 42], BLANK, { border: 1, radius: 5 }));
    out.push(box(3, 'mrMenuRow', [6, 158, 489, 54], m.menu, { padding: 3 }));
  }
  if (m.volume !== null) {
    out.push(box(8, 'mrVolBox', [527, 16, 36, 253], BLANK, { border: 1, radius: 5 }));
    out.push(box(9, 'mrVolBar', [535, 20, 33, DISPLAY_H - 20], m.volume));
    out.push(box(10, 'mrVolText', [487, 182, 62, 48], 'vol:'));
  }
  out.push(box(4, 'mrInput', [0, 0, DISPLAY_W, DISPLAY_H], BLANK, { capture: true }));
  return out;
}

/** Which optional parts are on the page; a change means a rebuild. */
export function layoutKey(m: PageModel): string {
  const parts = [m.menu !== null, m.clock !== null, m.volume !== null].map(Number).join('');
  const art = m.art ? `:art${m.art.side}` : ''; // a cover moves the track text: part of the layout
  return (m.mid ? `${parts}:${m.mid.x}:${m.mid.w}` : parts) + art; // the middle's geometry is part of the layout
}

/** Containers whose text differs from what is on the glasses (same layout). */
export function changedTexts(prev: ContainerSpec[], next: ContainerSpec[]): ContainerSpec[] {
  const before = new Map(prev.map((c) => [c.containerID, c.content]));
  return next.filter((c) => before.get(c.containerID) !== c.content);
}
