// Phone page model: which state, chip, card, texts and controls the Now Playing page shows
// (connection chip, track card, texts and controls). Pure: no DOM, no timers.
import type { HelperState } from './bridgeClient.ts';
import type { Link } from './controller.ts';
import type { View } from './layout.ts';

export type Tone = 'ok' | 'warn' | 'crit' | 'muted';

export type PhoneKind =
  | 'checking'
  | 'playing'
  | 'paused'
  | 'nothing'
  | 'helper-not-found'
  | 'first-run'
  | 'token-rejected'
  | 'no-access';

/** helper = card A (helper not found), rejected = card A for 401, access = card A for no-access, pair = card B. */
export type CardKind = 'helper' | 'rejected' | 'access' | 'pair';

export type PhoneModel = {
  kind: PhoneKind;
  chip: { tone: Tone; text: string };
  /** null = the art slot shows the album art (or its placeholder). */
  card: CardKind | null;
  /** Art slot shows the picture (when one loaded) instead of the placeholder. */
  showArt: boolean;
  /** Meta row under the art; null = hidden. */
  meta: { app: string; word: 'Playing' | 'Paused' | '' } | null;
  title: string;
  /** Title in the muted colour (not-connected states). */
  titleMuted: boolean;
  sub: string;
  progress: { pos: number; dur: number; enabled: boolean };
  transport: { enabled: boolean; seekEnabled: boolean; playing: boolean };
  volume: { enabled: boolean; vol: number; volMax: number };
};

export type ModelInput = {
  link: Link;
  view: View;
  state: HelperState | null;
  /** Poll interval while unreachable, for "Checking again every 5 s". */
  unreachableMs: number;
  /** Optimistic play/pause after a tap, until the next state settles it; null = none. */
  optimisticPlaying: boolean | null;
  /** The player refused a seek for the current track. */
  seekBlocked: boolean;
};

const APP_NAMES: Readonly<Record<string, string>> = {
  'com.google.android.apps.youtube.music': 'YouTube Music',
  'com.spotify.music': 'Spotify',
  'deezer.android.app': 'Deezer',
  'com.soundcloud.android': 'SoundCloud',
  'com.apple.android.music': 'Apple Music',
  'com.amazon.mp3': 'Amazon Music',
  'org.videolan.vlc': 'VLC',
};

/** Spec 8: known package -> label, unknown -> last segment capitalised, empty -> ''. */
export function appName(pkg: string): string {
  if (!pkg) return '';
  const known = APP_NAMES[pkg];
  if (known) return known;
  const last = pkg.split('.').filter(Boolean).at(-1) ?? '';
  return last ? last[0].toUpperCase() + last.slice(1) : '';
}

/** m:ss, h:mm:ss from one hour; '-:--' when the duration is unknown. */
export function timeText(ms: number, dur: number): string {
  if (!(dur > 0)) return '-:--';
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function spoken(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  const part = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (m === 0) return part(s, 'second');
  return `${part(m, 'minute')} ${part(s, 'second')}`;
}

/** aria-valuetext of the progress bar, e.g. "1 minute 24 seconds of 3 minutes 35 seconds". */
export function progressValueText(pos: number, dur: number): string {
  if (!(dur > 0)) return 'Unknown position';
  const d = Math.floor(dur / 1000);
  return `${spoken(Math.min(Math.floor(pos / 1000), d))} of ${spoken(d)}`;
}

export function artistLine(artist: string, album: string): string {
  return [artist, album].filter(Boolean).join(' · ');
}

const OFF = { pos: 0, dur: 0, enabled: false };

function notConnected(input: ModelInput, kind: PhoneKind, chip: PhoneModel['chip'], card: CardKind, sub: string): PhoneModel {
  const s = input.state;
  return {
    kind,
    chip,
    card,
    showArt: false,
    meta: null,
    title: kind === 'first-run' ? 'Not paired yet' : 'Not connected',
    titleMuted: true,
    sub,
    progress: OFF,
    transport: { enabled: false, seekEnabled: false, playing: false },
    volume: { enabled: false, vol: s?.vol ?? 0, volMax: s?.volMax ?? 0 },
  };
}

function checkingSub(input: ModelInput): string {
  return `Checking again every ${Math.round(input.unreachableMs / 1000)} s`;
}

function trackModel(input: ModelInput, view: Extract<View, { kind: 'track' }>, s: HelperState): PhoneModel {
  const playing = input.optimisticPlaying ?? view.state === 'playing';
  const checking = input.link === 'connecting';
  return {
    kind: checking ? 'checking' : playing ? 'playing' : 'paused',
    chip: checking ? { tone: 'muted', text: 'Checking…' } : { tone: 'ok', text: 'Connected' },
    card: null,
    showArt: true,
    meta: { app: appName(s.pkg), word: playing ? 'Playing' : 'Paused' },
    title: view.title || view.artist,
    titleMuted: false,
    sub: artistLine(view.title ? view.artist : '', s.album),
    progress: { pos: Math.min(view.pos, view.dur > 0 ? view.dur : view.pos), dur: view.dur, enabled: true },
    transport: { enabled: true, seekEnabled: !input.seekBlocked, playing },
    volume: { enabled: true, vol: s.vol, volMax: s.volMax },
  };
}

/** The Now Playing page for a link status, the controller's view and the last helper state. */
export function phoneModel(input: ModelInput): PhoneModel {
  const { view, state } = input;
  switch (view.kind) {
    case 'unpaired':
      return notConnected(input, 'first-run', { tone: 'warn', text: 'Not paired' }, 'pair', 'Your music will show up here');
    case 'wrong-token':
      return notConnected(input, 'token-rejected', { tone: 'crit', text: 'Token rejected' }, 'rejected', checkingSub(input));
    case 'helper-down':
    case 'blocked':
    case 'helper-error':
      return notConnected(input, 'helper-not-found', { tone: 'crit', text: 'Helper not found' }, 'helper', checkingSub(input));
    case 'no-access':
      return notConnected(input, 'no-access', { tone: 'warn', text: 'Helper needs access' }, 'access', '');
    case 'track':
      if (state) return trackModel(input, view, state);
      break;
    case 'nothing':
      return {
        kind: 'nothing',
        chip: { tone: 'ok', text: 'Connected' },
        card: null,
        showArt: false,
        meta: null,
        title: 'Nothing playing',
        titleMuted: false,
        sub: 'Start music in any app on this phone',
        progress: OFF,
        transport: { enabled: false, seekEnabled: false, playing: false },
        volume: { enabled: (state?.volMax ?? 0) > 0, vol: state?.vol ?? 0, volMax: state?.volMax ?? 0 },
      };
    default:
      break;
  }
  return {
    kind: 'checking',
    chip: { tone: 'muted', text: 'Checking…' },
    card: null,
    showArt: false,
    meta: null,
    title: '',
    titleMuted: false,
    sub: '',
    progress: OFF,
    transport: { enabled: false, seekEnabled: false, playing: false },
    volume: { enabled: false, vol: 0, volMax: 0 },
  };
}

export type CardText = {
  glyph: 'warning' | 'key';
  tone: Tone | 'on';
  heading: string;
  body: string;
  steps: string[];
  /** check = "Check now" (outlined), settings = "Open Settings" (filled). */
  buttons: ('check' | 'settings')[];
};

export const CARDS: Readonly<Record<CardKind, CardText>> = {
  helper: {
    glyph: 'warning',
    tone: 'crit',
    heading: "Can't reach the helper",
    body: 'Open Music Remote Helper on this phone and leave it running. Still nothing? Check the token.',
    steps: [],
    buttons: ['check', 'settings'],
  },
  rejected: {
    glyph: 'warning',
    tone: 'crit',
    heading: 'The helper refused the token',
    body: 'Copy the Pairing token again in the helper app.',
    steps: [],
    buttons: ['check', 'settings'],
  },
  access: {
    glyph: 'warning',
    tone: 'warn',
    heading: 'Allow notification access',
    body: 'Open Music Remote Helper and allow notification access, so it can see what plays.',
    steps: [],
    buttons: ['check'],
  },
  pair: {
    glyph: 'key',
    tone: 'on',
    heading: 'Pair with the helper',
    body: 'One-time setup on this phone:',
    steps: ['Install Music Remote Helper', 'Open it and copy the token', 'Paste the token in Settings'],
    buttons: ['settings'],
  },
};

/** Settings connection card (spec 4): dot tone, title, subtitle. */
export function connectionText(kind: PhoneKind): { tone: Tone; title: string; sub: string } {
  switch (kind) {
    case 'first-run':
      return { tone: 'warn', title: 'Not paired', sub: 'Paste the token from the helper app' };
    case 'token-rejected':
      return { tone: 'crit', title: 'Token rejected', sub: 'The helper did not accept this token' };
    case 'helper-not-found':
      return { tone: 'crit', title: 'Helper not found', sub: 'Open the helper app on this phone' };
    case 'no-access':
      return { tone: 'warn', title: 'Helper needs access', sub: 'Allow notification access in the helper' };
    case 'checking':
      return { tone: 'muted', title: 'Checking…', sub: '' };
    default:
      return { tone: 'ok', title: 'Connected', sub: 'Music Remote Helper on this phone' };
  }
}
