// Keeps the glasses page in step with a PageModel: create once, rebuild when the set of containers
// changes (spaced, with a timeout), otherwise send only changed texts. One update at a time; only
// the newest pending model is applied. SDK glue; the layout itself is pure (pageLayout.ts).
import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { changedTexts, containersFor, layoutKey } from './pageLayout.ts';
import type { ContainerSpec, PageModel } from './pageLayout.ts';

export type PageBridge = Pick<EvenAppBridge, 'createStartUpPageContainer' | 'rebuildPageContainer' | 'textContainerUpgrade'>;

export type PageOptions = {
  rebuildSpacingMs: number;
  rebuildTimeoutMs: number;
  textTimeoutMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (text: string) => void;
};

/** Resolves to the value, or to null when `ms` passes first (the BLE write may never answer). */
function within<T>(p: Promise<T>, ms: number, sleep: (ms: number) => Promise<void>): Promise<T | null> {
  return Promise.race([p, sleep(ms).then(() => null)]);
}

export function createGlassesPage(bridge: PageBridge, o: PageOptions) {
  let shown: ContainerSpec[] | null = null;
  let key = '';
  let lastBuild = -Infinity;
  let failed = false;
  let pending: PageModel | null = null;
  let busy = false;

  async function create(m: PageModel): Promise<void> {
    const next = containersFor(m);
    const textObject = next.map((c) => new TextContainerProperty(c));
    const r = await bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({ containerTotalNum: next.length, textObject }),
    );
    o.log(`glasses page: ${r}`);
    if (r !== StartUpPageCreateResult.success) {
      failed = true;
      return;
    }
    shown = next;
    key = layoutKey(m);
    lastBuild = o.now();
  }

  async function rebuild(m: PageModel): Promise<void> {
    const wait = lastBuild + o.rebuildSpacingMs - o.now();
    if (wait > 0) await o.sleep(wait);
    const next = containersFor(m);
    const textObject = next.map((c) => new TextContainerProperty(c));
    const call = bridge.rebuildPageContainer(new RebuildPageContainer({ containerTotalNum: next.length, textObject }));
    const ok = await within(call, o.rebuildTimeoutMs, o.sleep);
    lastBuild = o.now();
    if (!ok) return o.log(`glasses rebuild ${ok === null ? 'timed out' : 'refused'}`);
    shown = next;
    key = layoutKey(m);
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

  async function apply(m: PageModel): Promise<void> {
    if (shown === null) return create(m);
    if (layoutKey(m) !== key) return rebuild(m);
    return upgrade(m, shown);
  }

  async function flush(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      while (pending !== null && !failed) {
        const m = pending;
        pending = null;
        await apply(m).catch((e: unknown) => o.log(`glasses update failed: ${String(e)}`));
      }
    } finally {
      busy = false;
    }
  }

  return {
    show(m: PageModel): Promise<void> {
      pending = m;
      return flush();
    },
    /** Containers currently on the glasses (for tests and diagnostics). */
    get shown(): readonly ContainerSpec[] | null {
      return shown;
    },
  };
}
