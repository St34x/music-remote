// Settings sub-page: connection card, pairing token (masked, Show / Paste / Save), helper download,
// Diagnostics entry, version (spec section 4). The token is never logged; it is shown in clear only
// while Show is on.
import type { PhoneSettings } from './config.ts';
import { byId, copyText } from './dom.ts';
import { HINTS, TOKEN_MASK, tokenForm, tryOpen } from './phoneLogic.ts';
import { connectionText } from './phoneView.ts';
import type { PhoneKind } from './phoneView.ts';

export type SettingsDeps = {
  phone: PhoneSettings;
  version: string;
  onSave: (token: string) => void;
  onDiagnostics: () => void;
  open: (url: string, target: string) => unknown;
  /** Clipboard read, or null when the WebView has none (then Paste is hidden). */
  readClipboard: (() => Promise<string>) | null;
  announce: (text: string) => void;
};

export function mountSettings(doc: Document, deps: SettingsDeps) {
  const $ = <T extends HTMLElement>(id: string) => byId<T>(doc, id);
  const input = $<HTMLInputElement>('token');
  const field = $('field');
  const show = $<HTMLButtonElement>('show');
  const save = $<HTMLButtonElement>('save');
  const paste = $<HTMLButtonElement>('paste');
  const hint = $('hint');
  let saved = '';
  let revealed = false;
  let rejected = false;
  let revealTimer: ReturnType<typeof setTimeout> | null = null;

  function update(): void {
    const f = tokenForm(input.value, saved, revealed, rejected);
    input.type = f.display === 'plain' ? 'text' : 'password';
    field.classList.toggle('masked', f.display === 'mask');
    field.classList.toggle('empty', f.display === 'placeholder');
    field.classList.toggle('error', f.error);
    $('mask').textContent = f.display === 'mask' ? TOKEN_MASK : '';
    show.hidden = f.showButton === null;
    show.textContent = f.showButton ?? 'Show';
    show.setAttribute('aria-label', f.showButton === 'Hide' ? 'Hide token' : 'Show token');
    save.disabled = !f.saveEnabled;
    hint.classList.toggle('error', f.hint === 'error');
    $('hint-text').textContent = HINTS[f.hint];
  }

  function hide(): void {
    if (revealTimer !== null) clearTimeout(revealTimer);
    revealTimer = null;
    revealed = false;
  }

  input.addEventListener('input', update);
  show.addEventListener('click', () => {
    if (revealed) hide();
    else {
      revealed = true;
      revealTimer = setTimeout(() => {
        hide();
        update();
      }, deps.phone.showTokenMs);
    }
    update();
  });
  save.addEventListener('click', () => {
    const v = input.value.trim();
    hide();
    input.value = v;
    deps.onSave(v);
  });
  paste.hidden = deps.readClipboard === null;
  paste.addEventListener('click', () => {
    void (deps.readClipboard?.() ?? Promise.reject(new Error('no clipboard')))
      .then((text) => {
        input.value = text.trim();
        update();
      })
      .catch(() => input.focus());
  });

  // Download helper: try the system browser; after the attempt (blocked or not) the row offers the copy.
  const dlTitle = $('download-title');
  const download = $('download');
  let offerCopy = false;
  download.addEventListener('click', () => {
    const url = deps.phone.helperApkUrl;
    if (!offerCopy) {
      tryOpen(deps.open, url);
      offerCopy = true;
      dlTitle.textContent = 'Copy download link';
      download.setAttribute('aria-label', 'Copy download link');
      return;
    }
    void copyText(doc, url).then((ok) => {
      dlTitle.textContent = ok ? 'Link copied' : 'Copy download link';
      if (ok) deps.announce('Link copied');
      setTimeout(() => (dlTitle.textContent = 'Copy download link'), deps.phone.copiedMs);
    });
  });
  $('to-diag').addEventListener('click', () => deps.onDiagnostics());
  $('version').textContent = deps.version;
  update();

  return {
    /** The token now in the stores (masked in the field). */
    setSaved(token: string): void {
      saved = token;
      hide();
      input.value = token;
      update();
    },
    setKind(kind: PhoneKind): void {
      const c = connectionText(kind);
      $('conn-dot').dataset.tone = c.tone;
      $('conn-title').textContent = c.title;
      $('conn-sub').textContent = c.sub;
      const was = rejected;
      rejected = kind === 'token-rejected';
      if (was !== rejected) update();
    },
    focusToken(): void {
      input.focus();
    },
    /** Leaving the page hides a revealed token. */
    leave(): void {
      hide();
      update();
    },
  };
}

export type SettingsPage = ReturnType<typeof mountSettings>;
