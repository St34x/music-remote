// Glasses page layout: which text containers exist for a screen, where they sit, and the update
// plan (rebuild when the set changes, else only changed texts). Positions and sizes follow the
// community Now Playing plugin. Pure: no SDK, no DOM.

import type { Mid } from './compact.ts';

export type PageModel = {
  info: string;
  menu: string | null;
  clock: string | null;
  volume: string | null;
  /** Compact screen only: the "Artist – Title" line between the time and the clock. */
  mid?: Mid | null;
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

/** Containers for a model, in creation order; only `capture` receives input. */
export function containersFor(m: PageModel): ContainerSpec[] {
  const out = [box(1, 'mrTrack', [0, 0, 533, 200], m.info, { padding: 6 })];
  if (m.clock !== null) out.push(box(5, 'mrClock', [504, 4, 70, 48], m.clock));
  if (m.mid) out.push(box(6, 'mrMid', [m.mid.x, MID_Y, m.mid.w, MID_H], m.mid.text));
  if (m.menu !== null) {
    out.push(box(2, 'mrMenuBox', [6, 155, 489, 42], BLANK, { border: 1, radius: 5 }));
    out.push(box(3, 'mrMenuRow', [6, 158, 489, 54], m.menu, { padding: 3 }));
  }
  if (m.volume !== null) {
    out.push(box(8, 'mrVolBox', [527, 16, 36, 253], BLANK, { border: 1, radius: 5 }));
    out.push(box(9, 'mrVolBar', [535, 20, 33, 300], m.volume));
    out.push(box(10, 'mrVolText', [487, 182, 62, 48], 'vol:'));
  }
  out.push(box(4, 'mrInput', [0, 290, 576, 288], BLANK, { capture: true }));
  return out;
}

/** Which optional parts are on the page; a change means a rebuild. */
export function layoutKey(m: PageModel): string {
  const parts = [m.menu !== null, m.clock !== null, m.volume !== null].map(Number).join('');
  return m.mid ? `${parts}:${m.mid.x}:${m.mid.w}` : parts; // the middle's geometry is part of the layout
}

/** Containers whose text differs from what is on the glasses (same layout). */
export function changedTexts(prev: ContainerSpec[], next: ContainerSpec[]): ContainerSpec[] {
  const before = new Map(prev.map((c) => [c.containerID, c.content]));
  return next.filter((c) => before.get(c.containerID) !== c.content);
}
