// Album cover for the glasses: follows the helper's artId, loads and converts the image once per
// artId and keeps the last finished cover until the next one is ready (a track change with art on
// both sides then needs no page rebuild, only one image send). No art, a 404, an older helper
// without artId or any load error -> no cover. No SDK, no DOM: loading is injected.
import type { CoverOptions, Rgba } from './coverArt.ts';
import { coverImage } from './coverArt.ts';
import { createArtLoader } from './phoneLogic.ts';

export type GlassesArt = {
  /** The helper's artId of this cover (compare for equality only). */
  id: string;
  /** Bytes for `updateImageRawData`, in the format of CoverOptions.format. */
  data: Uint8Array;
};

export type GlassesArtDeps = {
  baseUrl: string;
  cover: CoverOptions;
  /** Fetch and decode the image at `url` (rejects on HTTP errors such as 404 no-art). */
  load: (url: string) => Promise<Rgba>;
  /** The cover changed (appeared, was replaced or went away): redraw. */
  changed: () => void;
  log: (text: string) => void;
  now: () => number;
};

export function createGlassesArt(deps: GlassesArtDeps) {
  const loader = createArtLoader(deps.baseUrl);
  let ready: GlassesArt | null = null;
  /** artId of the load in flight; a newer update makes an older load's result stale. */
  let loading: string | null = null;

  function drop(): void {
    loading = null;
    if (ready === null) return;
    ready = null;
    deps.changed();
  }

  async function load(id: string, url: string): Promise<void> {
    const t0 = deps.now();
    try {
      const img = await deps.load(url);
      if (loading !== id) return;
      const data = coverImage(img, deps.cover);
      loading = null;
      ready = { id, data };
      deps.log(`glasses art ${id}: ${img.width}x${img.height} -> ${deps.cover.side} px, ${data.length} bytes in ${Math.round(deps.now() - t0)} ms`);
      deps.changed();
    } catch (e) {
      if (loading !== id) return;
      loader.failed(id);
      deps.log(`glasses art ${id}: none (${e instanceof Error ? e.message : String(e)})`);
      drop();
    }
  }

  return {
    /** Every controller render: the artId of the last helper state (null = none) and the token. */
    update(artId: string | null, token: string): void {
      const step = loader.next(artId, token);
      if (step.kind === 'keep') return;
      if (step.kind === 'placeholder' || artId === null) return drop();
      loading = artId;
      void load(artId, step.url);
    },
    /** The finished cover, or null when there is none. */
    get current(): GlassesArt | null {
      return ready;
    },
  };
}

export type GlassesArtSource = ReturnType<typeof createGlassesArt>;
