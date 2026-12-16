// Keeps the glasses page in step with a PageModel: create once, rebuild when the set of containers
// changes (spaced, with a timeout), otherwise send only changed texts. The album cover goes out with
// updateImageRawData after every create/rebuild that has its container (a new page starts empty)
// and when its artId changes on the same layout, never otherwise. One update at a time; only the
// newest pending model is applied. SDK glue; the layout itself is pure (pageLayout.ts).
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { changedTexts, containersFor, imageFor, layoutKey } from './pageLayout.ts';
import type { ContainerSpec, PageModel } from './pageLayout.ts';

export type PageBridge = Pick<
  EvenAppBridge,
  'createStartUpPageContainer' | 'rebuildPageContainer' | 'textContainerUpgrade' | 'updateImageRawData'
>;

export type PageOptions = {
  rebuildSpacingMs: number;
  rebuildTimeoutMs: number;
  textTimeoutMs: number;
  /** An image send that does not answer within this is given up (ms). */
  imageTimeoutMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (text: string) => void;
};

/** Resolves to the value, or to null when `ms` passes first (the BLE write may never answer). */
function within<T>(p: Promise<T>, ms: number, sleep: (ms: number) => Promise<void>): Promise<T | null> {
  return Promise.race([p, sleep(ms).then(() => null)]);
}

/** The SDK payload of a page: the text containers plus the cover's image container when there is one. */
function payload(m: PageModel) {
  const next = containersFor(m);
  const image = imageFor(m);
  return {
    next,
    page: {
      containerTotalNum: next.length + (image ? 1 : 0),
      textObject: next.map((c) => new TextContainerProperty(c)),
      ...(image ? { imageObject: [new ImageContainerProperty(image)] } : {}),
    },
  };
}

export function createGlassesPage(bridge: PageBridge, o: PageOptions) {
  let shown: ContainerSpec[] | null = null;
  let key = '';
  let lastBuild = -Infinity;
  /** A create was tried (it may have worked, timed out or failed): from then on a rebuild comes first. */
  let createTried = false;
  let last: PageModel | null = null;
  let pending: PageModel | null = null;
  let busy = false;
  /** Bumped by reset(): an attempt that started before it must not publish its result. */
  let generation = 0;
  /** artId of the cover the glasses accepted on this page, and of a send that failed on it (no retry until the next build). */
  let artShown: string | null = null;
  let artFailed: string | null = null;

  async function spacing(): Promise<void> {
    const wait = lastBuild + o.rebuildSpacingMs - o.now();
    if (wait > 0) await o.sleep(wait);
  }

  function built(m: PageModel, next: ContainerSpec[]): void {
    shown = next;
    key = layoutKey(m);
    artShown = artFailed = null; // a new page starts with an empty image container
  }

  async function create(m: PageModel): Promise<void> {
    await spacing();
    const gen = generation;
    const { next, page } = payload(m);
    createTried = true;
    const call = bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
    const r = await within(call, o.rebuildTimeoutMs, o.sleep).catch((e: unknown) => `threw ${String(e)}`);
    lastBuild = o.now();
    o.log(`glasses page: ${r === null ? 'create timed out' : r}`);
    if (gen !== generation) return;
    if (r !== StartUpPageCreateResult.success) return; // not permanent: the next show() or a foreground-enter tries again
    built(m, next);
  }

  async function rebuild(m: PageModel): Promise<void> {
    await spacing();
    const gen = generation;
    const { next, page } = payload(m);
    const call = bridge.rebuildPageContainer(new RebuildPageContainer(page));
    const ok = await within(call, o.rebuildTimeoutMs, o.sleep);
    lastBuild = o.now();
    if (!ok) return o.log(`glasses rebuild ${ok === null ? 'timed out' : 'refused'}`);
    if (gen !== generation) return;
    built(m, next);
  }

  async function upgrade(m: PageModel, current: ContainerSpec[]): Promise<void> {
    for (const c of changedTexts(current, containersFor(m))) {
      const { containerID, containerName, content } = c;
      const msg = new TextContainerUpgrade({ containerID, containerName, contentOffset: 0, contentLength: content.length, content });
      const ok = await within(bridge.textContainerUpgrade(msg), o.textTimeoutMs, o.sleep);
      if (ok) current.splice(current.findIndex((s) => s.containerID === containerID), 1, c);
      else o.log(`glasses ${containerName} update ${ok === null ? 'timed out' : 'refused'}`);
    }
  }

  /** Send the cover when the page has its container and the glasses do not show this artId yet. */
  async function sendArt(m: PageModel): Promise<void> {
    const image = imageFor(m);
    const art = m.art;
    if (!art || !image || art.id === artShown || art.id === artFailed) return;
    const gen = generation;
    const t0 = o.now();
    const { containerID, containerName } = image;
    const msg = new ImageRawDataUpdate({ containerID, containerName, imageData: Array.from(art.data) });
    const call = bridge.updateImageRawData(msg);
    const r = await within(call, o.imageTimeoutMs, o.sleep).catch((e: unknown) => `threw ${String(e)}`);
    if (gen !== generation) return;
    if (r === ImageRawDataUpdateResult.success) artShown = art.id;
    else artFailed = art.id;
    o.log(`glasses art ${art.id} (${art.data.length} bytes): ${r === null ? 'timed out' : r} in ${Math.round(o.now() - t0)} ms`);
  }

  async function apply(m: PageModel): Promise<void> {
    if (shown === null) {
      if (createTried) await rebuild(m); // the page may exist already (failed or timed-out create, or back from the foreground)
      if (shown === null) await create(m);
    } else if (layoutKey(m) !== key) await rebuild(m);
    else await upgrade(m, shown);
    if (shown !== null && layoutKey(m) === key) await sendArt(m);
  }

  async function flush(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      while (pending !== null) {
        const m = pending;
        pending = null;
        const downBefore = shown === null && createTried;
        await apply(m).catch((e: unknown) => o.log(`glasses update failed: ${String(e)}`));
        if (downBefore && shown === null) break; // still down: wait for the next show() instead of spinning
      }
    } finally {
      busy = false;
    }
  }

  return {
    show(m: PageModel): Promise<void> {
      last = m;
      pending = m;
      return flush();
    },
    /**
     * The app came back to the foreground (or the page is in doubt): forget what is on the glasses
     * and build the page again from the newest model.
     */
    reset(): Promise<void> {
      generation += 1;
      shown = null;
      key = '';
      artShown = artFailed = null;
      pending = last;
      return flush();
    },
    /** Containers currently on the glasses (for tests and diagnostics). */
    get shown(): readonly ContainerSpec[] | null {
      return shown;
    },
    /** artId of the cover the glasses accepted on the current page, or null. */
    get artShown(): string | null {
      return artShown;
    },
  };
}
