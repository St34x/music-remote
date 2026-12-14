// Phone page shell: hash routes (#/, #/settings, #/diagnostics), the shared state from the
// controller's poll loop, and the glue between Now Playing, Settings and Diagnostics. No polling of
// its own: it renders on every controller render (poll answers and the 1 s tick).
import type { HelperState } from './bridgeClient.ts';
import type { Settings } from './config.ts';
import type { Link } from './controller.ts';
import { mountDiagPage } from './diagPage.ts';
import { byId, copyText, fillIcons } from './dom.ts';
import type { View } from './layout.ts';
import { mountNowPlaying } from './nowPlaying.ts';
import { controlLogText, createArtLoader, runControl, tryOpen } from './phoneLogic.ts';
import type { CommandPort, ControlId } from './phoneLogic.ts';
import { phoneModel } from './phoneView.ts';
import { mountSettings } from './settingsPage.ts';

export type PhoneDeps = {
  settings: Settings;
  version: string;
  port: CommandPort;
  pollNow: () => void;
  onSaveToken: (token: string) => void;
  onRunChecks: () => void;
};

type Route = '/' | '/settings' | '/diagnostics';
const PAGES: Record<Route, string> = { '/': 'page-main', '/settings': 'page-settings', '/diagnostics': 'page-diag' };
const PARENT: Record<Route, Route> = { '/': '/', '/settings': '/', '/diagnostics': '/settings' };

export function currentRoute(hash: string): Route {
  const r = hash.replace(/^#/, '') || '/';
  return r in PAGES ? (r as Route) : '/';
}

function trackKey(s: HelperState | null): string {
  return s ? `${s.pkg}\n${s.title}\n${s.artist}` : '';
}

export function mountPhonePage(doc: Document, deps: PhoneDeps) {
  const phone = deps.settings.phone;
  fillIcons(doc);
  const live = byId(doc, 'announce');
  const announce = (text: string): void => {
    live.textContent = '';
    setTimeout(() => (live.textContent = text), 50);
  };
  const diag = mountDiagPage(doc, {
    logSize: deps.settings.eventLogSize,
    copiedMs: phone.copiedMs,
    pressFlashMs: phone.pressFlashMs,
    announce,
    onRun: deps.onRunChecks,
  });
  const log = (text: string): void => diag.logEvent(text, new Date());
  const art = createArtLoader(deps.settings.helperBaseUrl);
  let token = '';
  let link: Link = 'connecting';
  let view: View = { kind: 'connecting' };
  let state: HelperState | null = null;
  let optimistic: boolean | null = null;
  let seekBlockedKey = '';
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let lastKind = '';

  function refresh(): void {
    const seekBlocked = seekBlockedKey !== '' && seekBlockedKey === trackKey(state);
    if (!seekBlocked) seekBlockedKey = '';
    const m = phoneModel({ link, view, state, unreachableMs: deps.settings.unreachableIntervalMs, optimisticPlaying: optimistic, seekBlocked });
    now.render(m);
    settings.setKind(m.kind);
    if (m.kind !== lastKind) {
      lastKind = m.kind;
      log(`state: ${m.kind}`);
    }
    const artId = state?.artId ?? null;
    const step = art.next(artId, token);
    if (step.kind === 'load') log('art changed');
    now.showArt(step, artId);
  }

  function notice(text: string): void {
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    now.setNotice(text);
    noticeTimer = setTimeout(() => now.setNotice(null), phone.seekNoticeMs);
  }

  async function control(id: ControlId): Promise<void> {
    if (id === 'toggle') {
      const playing = optimistic ?? (view.kind === 'track' && view.state === 'playing');
      optimistic = !playing;
      refresh();
    }
    const r = await runControl(id, deps.port, phone.seekStepSec);
    log(controlLogText(id, r, phone.seekStepSec));
    if (id === 'toggle') {
      optimistic = null;
      refresh();
    }
    if (r.kind === 'refused' && r.error === 'cannot-seek') {
      seekBlockedKey = trackKey(state);
      notice("Can't seek in this app");
      refresh();
    }
  }

  function installLink(el: HTMLElement): void {
    if (tryOpen((u, t) => window.open(u, t), phone.helperApkUrl)) return;
    void copyText(doc, phone.helperApkUrl).then((ok) => {
      if (!ok) return;
      const text = el.textContent;
      el.textContent = 'Link copied';
      announce('Link copied');
      setTimeout(() => (el.textContent = text), phone.copiedMs);
    });
  }

  function show(focusToken = false): void {
    const r = currentRoute(location.hash);
    for (const [route, id] of Object.entries(PAGES)) byId(doc, id).hidden = route !== r;
    if (r !== '/settings') settings.leave();
    window.scrollTo(0, 0);
    if (focusToken && r === '/settings') settings.focusToken();
  }

  function go(r: Route, focusToken = false): void {
    if (currentRoute(location.hash) === r) return show(focusToken);
    history.pushState({ mr: true }, '', `#${r}`);
    show(focusToken);
  }

  function back(): void {
    const st: unknown = history.state;
    if (typeof st === 'object' && st !== null && (st as { mr?: unknown }).mr === true) return history.back();
    history.replaceState(null, '', `#${PARENT[currentRoute(location.hash)]}`);
    show();
  }

  const now = mountNowPlaying(doc, {
    phone,
    onControl: (id) => void control(id),
    onCheckNow: () => deps.pollNow(),
    onOpenSettings: (focus) => go('/settings', focus),
    onInstallLink: installLink,
    onArtError: (artId) => now.showArt(art.failed(artId), artId),
  });
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  const settings = mountSettings(doc, {
    phone,
    version: deps.version,
    onSave: (t) => deps.onSaveToken(t),
    onDiagnostics: () => go('/diagnostics'),
    open: (u, t) => window.open(u, t),
    readClipboard: clip && typeof clip.readText === 'function' ? () => clip.readText() : null,
    announce,
  });
  doc.querySelectorAll<HTMLButtonElement>('.back').forEach((b) => b.addEventListener('click', back));
  window.addEventListener('popstate', () => show());
  window.addEventListener('hashchange', () => show());
  show();
  refresh();

  return {
    diag,
    logEvent: log,
    /** The token now saved (Settings shows it masked). */
    setToken(t: string): void {
      token = t;
      settings.setSaved(t);
      refresh();
    },
    /** Every controller render: link status, the view and the last helper state. */
    update(l: Link, v: View, s: HelperState | null): void {
      link = l;
      view = v;
      state = s;
      refresh();
    },
  };
}

export type PhonePage = ReturnType<typeof mountPhonePage>;
