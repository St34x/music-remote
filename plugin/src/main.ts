// Entry point: wires the SDK bridge, the glasses text container, the controller and the phone page.
import {
  CreateStartUpPageContainer,
  OsEventTypeList,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge, EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { createBridgeClient } from './bridgeClient.ts';
import { defaultSettings } from './config.ts';
import { createController } from './controller.ts';
import type { Controller } from './controller.ts';
import { mountDiagPanel } from './diagPanel.ts';
import { buildProbes, envLines, report, runChecks } from './diagnostics.ts';
import type { ProbeResult } from './diagnostics.ts';
import { actionFor, createDeduper, readInput } from './gestures.ts';
import { linkText, mountPhonePage } from './phonePage.ts';
import type { PhonePage } from './phonePage.ts';
import { PLUGIN_VERSION, SDK_VERSION } from './version.ts';

const settings = defaultSettings;
const CONTAINER = { containerID: 1, containerName: 'main' };
const BRIDGE_WAIT_MS = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** Sends text updates one at a time; only the newest pending text is sent. */
function createTextSink(bridge: EvenAppBridge, page: PhonePage) {
  let busy = false;
  let pending: string | null = null;
  async function flush(): Promise<void> {
    if (busy || pending === null) return;
    busy = true;
    const content = pending;
    pending = null;
    try {
      const ok = await bridge.textContainerUpgrade(new TextContainerUpgrade({ ...CONTAINER, content }));
      if (!ok) page.logEvent('glasses text update refused');
    } catch (e) {
      page.logEvent(`glasses text update failed: ${String(e)}`);
    } finally {
      busy = false;
      void flush();
    }
  }
  return (text: string) => {
    pending = text;
    void flush();
  };
}

async function createPage(bridge: EvenAppBridge, text: string): Promise<StartUpPageCreateResult> {
  const textObject = [
    new TextContainerProperty({
      ...CONTAINER,
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 288,
      paddingLength: 8,
      content: text,
      isEventCapture: 1,
    }),
  ];
  return bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: 1, textObject }));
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

function handleEvent(bridge: EvenAppBridge, ctl: Controller, page: PhonePage, ev: EvenHubEvent): void {
  if (ev.sysEvent?.eventType === OsEventTypeList.FOREGROUND_ENTER_EVENT) void ctl.pollNow();
  const input = readInput(ev);
  if (!input) return;
  const action = actionFor(input.gesture);
  const what = action.kind === 'command' ? action.cmd : action.kind;
  page.logEvent(`${input.gesture} from ${input.source} (${input.raw}) -> ${what}`);
  if (action.kind === 'command') {
    void ctl.command(action.cmd).then((r) => {
      if (r.kind !== 'ok') page.logEvent(`${action.cmd} failed: ${r.kind}`);
    });
  } else if (action.kind === 'exit') {
    void bridge.shutDownPageContainer(settings.exitMode);
  }
}

async function main(): Promise<void> {
  let token = '';
  let ctl: Controller | null = null;
  let bridge: EvenAppBridge | null = null;
  const page = mountPhonePage(document, settings.eventLogSize, (t) => {
    token = t;
    const save = bridge ? bridge.setLocalStorage(settings.tokenStorageKey, t) : Promise.resolve(false);
    void save.then((ok) => page.logEvent(ok ? 'token saved' : 'token NOT saved (no app storage)'));
    void ctl?.resetAndPoll();
  });
  page.setStatus('Waiting for the app bridge');
  const refreshDiag = setupDiagnostics(() => bridge, () => token);
  bridge = await withTimeout(waitForEvenAppBridge(), BRIDGE_WAIT_MS);
  if (bridge) token = (await bridge.getLocalStorage(settings.tokenStorageKey).catch(() => '')) ?? '';
  page.setToken(token);
  void refreshDiag();

  const client = createBridgeClient({
    baseUrl: settings.helperBaseUrl,
    timeoutMs: settings.requestTimeoutMs,
    getToken: () => token,
  });
  const b = bridge;
  const sink = b ? createTextSink(b, page) : null;
  let pageReady = false;
  ctl = createController({
    client,
    settings,
    hasToken: () => token !== '',
    onText: (text) => {
      if (pageReady) sink?.(text);
    },
    onLink: (link) => page.setStatus(linkText(link)),
  });
  page.setStatus(linkText(ctl.link));
  if (!b) {
    page.logEvent('no app bridge: glasses display and token storage unavailable');
    ctl.start();
    return;
  }
  ctl.start();
  const created = await createPage(b, ctl.text);
  page.logEvent(`glasses page: ${created}`);
  pageReady = created === StartUpPageCreateResult.success;
  if (pageReady) sink?.(ctl.text);
  const dedupe = createDeduper(settings.gestureDedupMs);
  const c = ctl;
  b.onEvenHubEvent((ev) => {
    const input = readInput(ev);
    if (input && !dedupe(input)) return;
    handleEvent(b, c, page, ev);
  });
}

void main();
