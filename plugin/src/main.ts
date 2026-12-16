// Entry point: wires the SDK bridge, the glasses page, the controller, the tap menu and the phone page.
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { createBridgeClient } from './bridgeClient.ts';
import type { CommandResult } from './bridgeClient.ts';
import { loadRgba } from './artFetch.ts';
import { defaultSettings } from './config.ts';
import { createController } from './controller.ts';
import type { Controller } from './controller.ts';
import { buildProbes, envLines, report, runChecks, summarize } from './diagnostics.ts';
import type { ProbeResult } from './diagnostics.ts';
import { handleEvent, requestExit } from './events.ts';
import { createGlassesArt } from './glassesArt.ts';
import { createGlassesPage } from './glassesPage.ts';
import { createDeduper, readInput } from './gestures.ts';
import { mountPhonePage } from './phonePage.ts';
import type { PhonePage } from './phonePage.ts';
import type { CommandPort } from './phoneLogic.ts';
import { createTokenStore } from './tokenStore.ts';
import type { SyncStore } from './tokenStore.ts';
import { createUi } from './ui.ts';
import { PLUGIN_VERSION, SDK_VERSION } from './version.ts';

const settings = defaultSettings;
const BRIDGE_WAIT_MS = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

function colorScheme(): 'dark' | 'light' {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Diagnostics page: environment facts, then the checks on "Run checks". */
function createDiagnostics(page: () => PhonePage, getBridge: () => EvenAppBridge | null, getToken: () => string) {
  let results: ProbeResult[] = [];
  let checkedAt: Date | null = null;
  async function env(): Promise<string[]> {
    const b = getBridge();
    const info = b ? await withTimeout(b.getDeviceInfo().catch(() => null), BRIDGE_WAIT_MS) : null;
    return envLines({
      href: location.href,
      origin: location.origin,
      userAgent: navigator.userAgent,
      secureContext: window.isSecureContext,
      pluginVersion: PLUGIN_VERSION,
      sdkVersion: SDK_VERSION,
      bridge: b !== null,
      deviceModel: info?.model ?? '',
      tokenSet: getToken() !== '',
      colorScheme: colorScheme(),
    });
  }
  const show = async (): Promise<void> =>
    page().diag.setReport(report(await env(), results, getToken()), summarize(results), checkedAt);
  const deps = {
    fetchImpl: (u: string, i?: RequestInit) => fetch(u, i),
    timeoutMs: settings.requestTimeoutMs,
    now: () => Math.round(performance.now()),
  };
  return {
    show,
    run(): void {
      page().diag.setBusy(true);
      void runChecks(buildProbes(settings, getToken()), deps)
        .then((r) => {
          results = r;
          checkedAt = new Date();
          return show();
        })
        .finally(() => page().diag.setBusy(false));
    },
  };
}

function localStore(): SyncStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  let token = '';
  let ctl: Controller | null = null;
  let bridge: EvenAppBridge | null = null;
  let store = createTokenStore(settings.tokenStorageKey, null, localStore());
  const notStarted: CommandResult = { kind: 'unreachable', reason: 'helper-down', error: 'not started' };
  const port: CommandPort = {
    command: (cmd, src) => (ctl ? ctl.command(cmd, src) : Promise.resolve(notStarted)),
    seek: (ms, src) => (ctl ? ctl.seek(ms, src) : Promise.resolve(notStarted)),
  };
  const diagnostics = createDiagnostics(() => page, () => bridge, () => token);
  const page: PhonePage = mountPhonePage(document, {
    settings,
    version: `Plugin ${PLUGIN_VERSION} · SDK ${SDK_VERSION}`,
    port,
    pollNow: () => void ctl?.pollNow(),
    onSaveToken: (t) => {
      token = t;
      page.setToken(t);
      void store.save(t).then((ok) => page.logEvent(ok ? 'token saved' : 'token NOT saved (no storage)'));
      void ctl?.resetAndPoll();
      void diagnostics.show();
    },
    onRunChecks: () => diagnostics.run(),
  });
  void diagnostics.show();
  bridge = await withTimeout(waitForEvenAppBridge(), BRIDGE_WAIT_MS);
  store = createTokenStore(settings.tokenStorageKey, bridge, localStore());
  token = await store.load();
  page.setToken(token);
  void diagnostics.show();

  const client = createBridgeClient({
    baseUrl: settings.helperBaseUrl,
    timeoutMs: settings.requestTimeoutMs,
    getToken: () => token,
  });
  const b = bridge;
  const log = (t: string): void => {
    page.logEvent(t);
    console.info(`[music-remote] ${t}`); // the same line in the Even app's developer console (never carries the token)
  };
  const glasses = b
    ? createGlassesPage(b, {
        rebuildSpacingMs: settings.menu.rebuildSpacingMs,
        rebuildTimeoutMs: settings.menu.rebuildTimeoutMs,
        textTimeoutMs: settings.menu.textTimeoutMs,
        imageTimeoutMs: settings.glassesArt.imageTimeoutMs,
        now: () => performance.now(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        log,
      })
    : null;
  const cover =
    b && settings.glassesArt.enabled
      ? createGlassesArt({
          baseUrl: settings.helperBaseUrl,
          cover: settings.glassesArt,
          load: loadRgba,
          changed: () => redraw(),
          log,
          now: () => performance.now(),
        })
      : null;
  const accepted = (r: CommandResult): boolean => {
    if (r.kind !== 'ok') log(`command failed: ${r.kind}${r.kind === 'refused' ? ` (${r.error})` : ''}`);
    return r.kind === 'ok';
  };
  const ui = createUi({
    settings: settings.menu,
    timers: {
      now: () => performance.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    },
    date: () => new Date(),
    send: async (cmd, src) => (ctl ? accepted(await ctl.command(cmd, src)) : false),
    seek: async (ms, src) => (ctl ? accepted(await ctl.seek(ms, src)) : false),
    pollNow: () => void ctl?.pollNow(),
    exit: () => (b ? requestExit(b, settings.exitMode, log) : log('no app bridge: cannot exit')),
    changed: () => redraw(),
    log,
  });
  function redraw(): void {
    if (!glasses || !ctl) return;
    const s = ui.screen();
    const c = s.art ? (cover?.current ?? null) : null;
    const art = c ? { ...c, side: settings.glassesArt.side } : null;
    void glasses.show({ info: s.info ?? ctl.text, menu: s.menu, clock: s.clock, volume: s.volume, mid: s.mid, art });
  }
  ctl = createController({
    client,
    settings,
    hasToken: () => token !== '',
    onText: redraw,
    onView: (view, state) => {
      cover?.update(state?.artId ?? null, token);
      ui.onView(view, state);
      if (ctl) page.update(ctl.link, view, state);
    },
  });
  if (!b) log('no app bridge: glasses display and token storage unavailable');
  ctl.start();
  setInterval(() => ui.tick(), settings.tickIntervalMs);
  if (!b) return;
  const dedupe = createDeduper(settings.gestureDedupMs);
  const deps = {
    ui,
    ctl,
    onForeground: () => {
      log('foreground: rebuilding the glasses page');
      void glasses?.reset();
    },
    log,
  };
  b.onEvenHubEvent((ev) => {
    const input = readInput(ev);
    if (input && !dedupe(input)) return;
    handleEvent(deps, ev);
  });
}

void main();
