// Phone page logic without DOM: what each control sends, when the album art reloads, and the token
// form state (spec sections 2.2, 4, 6). Pure apart from the injected command port.
import { artUrl } from './bridgeClient.ts';
import type { Command, CommandResult } from './bridgeClient.ts';

export type ControlId = 'prev' | 'seekBack' | 'toggle' | 'seekFwd' | 'next' | 'volDown' | 'volUp';

export type CommandPort = {
  command(cmd: Command, src?: string): Promise<CommandResult>;
  seek(byMs: number, src?: string): Promise<CommandResult>;
};

const COMMANDS: Readonly<Record<ControlId, Command | 'seek-back' | 'seek-fwd'>> = {
  prev: 'prev',
  seekBack: 'seek-back',
  toggle: 'toggle',
  seekFwd: 'seek-fwd',
  next: 'next',
  volDown: 'voldown',
  volUp: 'volup',
};

/** The existing POST /v1/command action of a control; `src` tells the helper's log it came from the phone. */
export function runControl(id: ControlId, port: CommandPort, seekStepSec: number): Promise<CommandResult> {
  const c = COMMANDS[id];
  const src = `phone ${id}`;
  if (c === 'seek-back' || c === 'seek-fwd') return port.seek((c === 'seek-fwd' ? 1 : -1) * seekStepSec * 1000, src);
  return port.command(c, src);
}

/** Event log text of a finished control (never carries the token). */
export function controlLogText(id: ControlId, r: CommandResult, seekStepSec: number): string {
  const what: Record<ControlId, string> = {
    prev: 'command prev',
    seekBack: `seek -${seekStepSec} s`,
    toggle: 'command toggle',
    seekFwd: `seek +${seekStepSec} s`,
    next: 'command next',
    volDown: 'volume down',
    volUp: 'volume up',
  };
  const outcome = r.kind === 'ok' ? 'ok' : r.kind === 'refused' ? r.error : r.kind;
  return `${what[id]}: ${outcome}`;
}

export type ArtStep = { kind: 'keep' } | { kind: 'load'; url: string } | { kind: 'placeholder' };

/**
 * Album art: a new <img> load only when artId changes; artId null (or an older helper without the
 * field) -> placeholder; a failed load (404 no-art, image error) -> placeholder until the next artId.
 */
export function createArtLoader(baseUrl: string) {
  let current: string | null = null;
  let showing = false;
  return {
    next(artId: string | null, token: string): ArtStep {
      if (artId === current) return { kind: 'keep' };
      current = artId;
      if (artId === null || !token) {
        const was = showing;
        showing = false;
        return was ? { kind: 'placeholder' } : { kind: 'keep' };
      }
      showing = true;
      return { kind: 'load', url: artUrl(baseUrl, token, artId) };
    },
    /** The image for artId failed: placeholder; the same artId does not retry. */
    failed(artId: string | null): ArtStep {
      if (artId !== current) return { kind: 'keep' };
      showing = false;
      return { kind: 'placeholder' };
    },
    get artId(): string | null {
      return current;
    },
  };
}

export const TOKEN_MASK = '•'.repeat(20);

/** 32 hex characters after trimming (the helper's token format). */
export function isTokenShape(value: string): boolean {
  return /^[0-9a-fA-F]{32}$/.test(value.trim());
}

export type TokenHint = 'saved' | 'empty' | 'error';

export type TokenForm = {
  /** What the field shows: the mask, the plain value (Show), or '' (placeholder). */
  display: 'mask' | 'plain' | 'placeholder';
  showButton: 'Show' | 'Hide' | null;
  saveEnabled: boolean;
  hint: TokenHint;
  error: boolean;
};

/** Token card state from the field value, the saved token, Show and whether the helper said 401. */
export function tokenForm(value: string, saved: string, revealed: boolean, rejected: boolean): TokenForm {
  const v = value.trim();
  const same = v === saved;
  const error = rejected && same && saved !== '';
  return {
    display: value === '' ? 'placeholder' : revealed ? 'plain' : 'mask',
    showButton: value === '' ? null : revealed ? 'Hide' : 'Show',
    saveEnabled: !same && isTokenShape(v),
    hint: error ? 'error' : same && saved !== '' ? 'saved' : 'empty',
    error,
  };
}

export const HINTS: Readonly<Record<TokenHint, string>> = {
  saved: 'Saved. It stays on this phone only.',
  empty: 'In the helper app, tap Copy under Pairing token.',
  error: 'Wrong token. Copy it again from the helper.',
};

/** Try the system browser; false when the host blocked it (null window or an exception). */
export function tryOpen(open: (url: string, target: string) => unknown, url: string): boolean {
  try {
    return open(url, '_blank') != null;
  } catch {
    return false;
  }
}
