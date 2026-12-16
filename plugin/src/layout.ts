// Pure text layout for the glasses text container. No SDK, no DOM.

export type TrackState = 'playing' | 'paused' | 'stopped';

export type View =
  | { kind: 'connecting' }
  | { kind: 'helper-down' }
  | { kind: 'blocked' }
  | { kind: 'helper-error' }
  | { kind: 'wrong-token' }
  | { kind: 'unpaired' }
  | { kind: 'no-access' }
  | { kind: 'nothing' }
  | { kind: 'track'; state: TrackState; title: string; artist: string; pos: number; dur: number };

export type LayoutLimits = { maxLineChars: number; maxTextBytes: number };

/** Glasses header; must equal the display name in app.json (test/version.test.ts checks it). */
export const APP_NAME = 'Music Remote';

export const MESSAGES = {
  connecting: 'Connecting to helper',
  'helper-down': 'Install and start Music Remote Helper (Android) on this phone',
  blocked: 'Blocked by app',
  'helper-error': 'Helper error',
  'wrong-token': 'Wrong token',
  unpaired: 'Open Music Remote on your phone and paste the helper token',
  'no-access': 'Allow notification access in helper',
  nothing: 'Nothing playing',
} as const;

/** ASCII only: the firmware font's coverage of symbol glyphs is not documented. */
export const STATE_SYMBOL: Record<TrackState, string> = { playing: '>', paused: '||', stopped: '[]' };

const ELLIPSIS = '...';
const encoder = new TextEncoder();

export function utf8Bytes(s: string): number {
  return encoder.encode(s).length;
}

/** Cut to at most maxChars code points and maxBytes UTF-8 bytes; adds '...' when cut. */
export function truncate(text: string, maxChars: number, maxBytes: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const cps = Array.from(clean);
  if (cps.length <= maxChars && utf8Bytes(clean) <= maxBytes) return clean;
  const out: string[] = [];
  let bytes = utf8Bytes(ELLIPSIS);
  for (const cp of cps) {
    const b = utf8Bytes(cp);
    if (out.length + 1 + ELLIPSIS.length > maxChars || bytes + b > maxBytes) break;
    out.push(cp);
    bytes += b;
  }
  return out.join('').trimEnd() + ELLIPSIS;
}

/** ms -> m:ss with two-digit minutes (mm:ss); minutes are not wrapped at 60. */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Greedy word wrap for the fixed status messages (they must never be cut). */
export function wrap(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.length - 1;
    if (last >= 0 && Array.from(out[last]).length + 1 + Array.from(word).length <= maxChars) out[last] += ` ${word}`;
    else out.push(word);
  }
  return out;
}

function lines(view: View, maxChars: number): string[] {
  if (view.kind !== 'track') return [APP_NAME, ...wrap(MESSAGES[view.kind], maxChars)];
  const dur = view.dur > 0 ? formatTime(view.dur) : '--:--';
  const pos = view.dur > 0 ? Math.min(view.pos, view.dur) : view.pos;
  return [
    `${STATE_SYMBOL[view.state]} ${APP_NAME}`,
    view.title || 'Unknown title',
    view.artist,
    `${formatTime(pos)} / ${dur}`,
  ];
}

/** Render the whole container text; always non-empty and within limits.maxTextBytes. */
export function renderText(view: View, limits: LayoutLimits): string {
  const ls = lines(view, limits.maxLineChars);
  const perLineBytes = Math.floor((limits.maxTextBytes - (ls.length - 1)) / ls.length);
  return ls.map((l) => truncate(l, limits.maxLineChars, perLineBytes)).join('\n');
}
