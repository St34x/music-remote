// Entry point: wires the SDK bridge, the glasses page, the controller, the tap menu and the phone page.
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { createBridgeClient } from './bridgeClient.ts';
import type { CommandResult } from './bridgeClient.ts';
import { defaultSettings } from './config.ts';
import { createController } from './controller.ts';
import type { Controller } from './controller.ts';
import { mountDiagPanel } from './diagPanel.ts';
import { buildProbes, envLines, report, runChecks } from './diagnostics.ts';
import type { ProbeResult } from './diagnostics.ts';
import { handleEvent, requestExit } from './events.ts';
import { createGlassesPage } from './glassesPage.ts';
import { createDeduper, readInput } from './gestures.ts';
import { linkText, mountPhonePage } from './phonePage.ts';
import { createTokenStore } from './tokenStore.ts';
import type { SyncStore } from './tokenStore.ts';
import { createUi } from './ui.ts';
import { PLUGIN_VERSION, SDK_VERSION } from './version.ts';

const settings = defaultSettings;
const BRIDGE_WAIT_MS = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** Diagnostics panel on the phone page: environment facts, then the five checks on "Run checks". */
function setupDiagnostics(getBridge: () => EvenAppBridge | null, getToken: () => string): () => Promise<void> {
  let results: ProbeResult[] = [];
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
    });
  }
  const show = async (): Promise<void> => panel.setText(report(await env(), results, getToken()));
  const deps = {
    fetchImpl: (u: string, i?: RequestInit) => fetch(u, i),
    timeoutMs: settings.requestTimeoutMs,
    now: () => Math.round(performance.now()),
  };
  const panel = mountDiagPanel(document, () => {
    panel.setBusy(true);
    void runChecks(buildProbes(settings, getToken()), deps)
      .then((r) => {
        results = r;
        return show();
      })
      .finally(() => panel.setBusy(false));
  });
  void show();
  return show;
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
  const page = mountPhonePage(document, settings.eventLogSize, (t) => {
    token = t;
    void store.save(t).then((ok) => page.logEvent(ok ? 'token saved' : 'token NOT saved (no storage)'));
    void ctl?.resetAndPoll();
  });
  page.setStatus('Waiting for the app bridge');
  const refreshDiag = setupDiagnostics(() => bridge, () => token);
  bridge = await withTimeout(waitForEvenAppBridge(), BRIDGE_WAIT_MS);
  store = createTokenStore(settings.tokenStorageKey, bridge, localStore());
  token = await store.load();
  page.setToken(token);
  void refreshDiag();

  const client = createBridgeClient({
    baseUrl: settings.helperBaseUrl,
    timeoutMs: settings.requestTimeoutMs,
    getToken: () => token,
  });
  const b = bridge;
  const log = (t: string): void => page.logEvent(t);
  const glasses = b
    ? createGlassesPage(b, {
        rebuildSpacingMs: settings.menu.rebuildSpacingMs,
        rebuildTimeoutMs: settings.menu.rebuildTimeoutMs,
        textTimeoutMs: settings.menu.textTimeoutMs,
        now: () => performance.now(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        log,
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
    void glasses.show({ info: s.info ?? ctl.text, menu: s.menu, clock: s.clock, volume: s.volume, mid: s.mid });
  }
  ctl = createController({
    client,
    settings,
    hasToken: () => token !== '',
    onText: redraw,
    onView: (view, state) => ui.onView(view, state),
    onLink: (link) => page.setStatus(linkText(link)),
  });
  page.setStatus(linkText(ctl.link));
  if (!b) log('no app bridge: glasses display and token storage unavailable');
  ctl.start();
  setInterval(() => ui.tick(), settings.tickIntervalMs);
  if (!b) return;
  const dedupe = createDeduper(settings.gestureDedupMs);
  const deps = { ui, ctl, log };
  b.onEvenHubEvent((ev) => {
    const input = readInput(ev);
    if (input && !dedupe(input)) return;
    handleEvent(deps, ev);
  });
}

void main();
