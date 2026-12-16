import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ImageRawDataUpdateResult, StartUpPageCreateResult } from '@evenrealities/even_hub_sdk';
import { ART_ID, DISPLAY_H, DISPLAY_W, changedTexts, containersFor, imageFor, layoutKey } from '../src/pageLayout.ts';
import type { ArtModel, PageModel } from '../src/pageLayout.ts';
import { createGlassesPage } from '../src/glassesPage.ts';
import type { PageBridge } from '../src/glassesPage.ts';
import { glyph, menuLine, minimalText, playTime, volumeColumn, WIDE_SPACE } from '../src/menu.ts';

const idle: PageModel = { info: 'Song', menu: null, clock: '09:05', volume: null };

describe('page layout (positions as in the reference)', () => {
  it('idle: info, clock and the full-screen capture area; only capture takes input', () => {
    const c = containersFor(idle);
    assert.deepEqual(c.map((x) => [x.containerID, x.containerName]), [[1, 'mrTrack'], [5, 'mrClock'], [4, 'mrInput']]);
    assert.deepEqual(c.map((x) => x.isEventCapture), [0, 0, 1]);
    const info = c[0];
    assert.deepEqual([info.xPosition, info.yPosition, info.width, info.height, info.paddingLength], [0, 0, 533, 200, 6]);
    const cap = c[2];
    assert.deepEqual([cap.xPosition, cap.yPosition, cap.width, cap.height, cap.content], [0, 0, 576, 288, ' ']);
  });

  it('menu: a rounded frame and the controls line at the bottom', () => {
    const c = containersFor({ ...idle, menu: 'M' });
    const frame = c.find((x) => x.containerName === 'mrMenuBox');
    const controls = c.find((x) => x.containerName === 'mrMenuRow');
    assert.deepEqual(
      [frame?.xPosition, frame?.yPosition, frame?.width, frame?.height, frame?.borderWidth, frame?.borderRadius],
      [6, 155, 489, 42, 1, 5],
    );
    assert.deepEqual([controls?.xPosition, controls?.yPosition, controls?.width, controls?.height, controls?.content], [6, 158, 489, 54, 'M']);
  });

  it('volume: frame, bar and label at the right edge; at most 8 text containers', () => {
    const c = containersFor({ info: 'x', menu: null, clock: null, volume: 'V' });
    assert.deepEqual(c.map((x) => x.containerID), [1, 8, 9, 10, 4]);
    assert.equal(c.find((x) => x.containerID === 10)?.content, 'vol:');
    assert.deepEqual([c[2].xPosition, c[2].yPosition, c[2].width, c[2].height], [535, 20, 33, 268]);
    assert.ok(containersFor({ info: 'x', menu: 'm', clock: 'c', volume: 'v' }).length <= 8);
  });

  it('every container of every layout lies inside the 576 x 288 display', () => {
    const parts = [null, 'x'] as const;
    for (const menu of parts) for (const clock of parts) for (const volume of parts) {
      for (const mid of [null, { x: 200, w: 250, text: 'Artist – Title' }]) {
        for (const c of containersFor({ info: 'i', menu, clock, volume, mid })) {
          const at = `${c.containerName} (menu ${menu}, clock ${clock}, volume ${volume}, mid ${mid !== null})`;
          assert.ok(c.xPosition >= 0 && c.yPosition >= 0, `${at} starts inside`);
          assert.ok(c.xPosition + c.width <= DISPLAY_W && c.yPosition + c.height <= DISPLAY_H, `${at} ends inside`);
        }
      }
    }
  });

  it('layout key changes only with the set of parts; changed texts are found by id', () => {
    assert.equal(layoutKey(idle), layoutKey({ ...idle, info: 'other', clock: '10:00' }));
    assert.notEqual(layoutKey(idle), layoutKey({ ...idle, menu: 'm' }));
    const diff = changedTexts(containersFor(idle), containersFor({ ...idle, clock: '09:06' }));
    assert.deepEqual(diff.map((c) => c.containerName), ['mrClock']);
  });
});

function fakeBridge(createResult = StartUpPageCreateResult.success, imageResult = ImageRawDataUpdateResult.success) {
  const calls: string[] = [];
  const ids = (p: { textObject?: { containerID?: number }[]; imageObject?: { containerID?: number }[]; containerTotalNum?: number }) =>
    `${p.textObject?.map((t) => t.containerID).join(',')}${p.imageObject ? ` img${p.imageObject.map((i) => i.containerID).join(',')} total${p.containerTotalNum}` : ''}`;
  const bridge: PageBridge = {
    createStartUpPageContainer: async (p) => {
      calls.push(`create ${ids(p)}`);
      return createResult;
    },
    rebuildPageContainer: async (p) => {
      calls.push(`rebuild ${ids(p)}`);
      return true;
    },
    textContainerUpgrade: async (u) => {
      calls.push(`text ${u.containerID} ${u.content} ${u.contentOffset}/${u.contentLength}`);
      return true;
    },
    updateImageRawData: async (u) => {
      const data = u.imageData as number[];
      calls.push(`image ${u.containerID} ${u.containerName} ${data.length}`);
      return imageResult;
    },
  };
  return { bridge, calls };
}

function opts(now: { t: number }, slept: number[]) {
  return {
    rebuildSpacingMs: 400,
    rebuildTimeoutMs: 4000,
    textTimeoutMs: 3000,
    imageTimeoutMs: 5000,
    now: () => now.t,
    sleep: async (ms: number) => {
      if (ms < 3000) {
        slept.push(ms);
        now.t += ms;
      } else await new Promise(() => undefined);
    },
    log: () => undefined,
  };
}

describe('glasses page updates', () => {
  it('creates once, then sends only changed texts with offset 0 and the full length', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(idle);
    await page.show({ ...idle, info: 'Song 2' });
    await page.show({ ...idle, info: 'Song 2' });
    assert.deepEqual(f.calls, ['create 1,5,4', 'text 1 Song 2 0/6']);
  });

  it('rebuilds when the menu appears, at least 400 ms after the last build', async () => {
    const f = fakeBridge();
    const now = { t: 0 };
    const slept: number[] = [];
    const page = createGlassesPage(f.bridge, opts(now, slept));
    await page.show(idle);
    now.t += 100;
    await page.show({ ...idle, menu: 'M' });
    assert.deepEqual(f.calls, ['create 1,5,4', 'rebuild 1,5,2,3,4']);
    assert.deepEqual(slept, [300]);
    await page.show({ ...idle, menu: 'N' });
    assert.equal(f.calls.at(-1), 'text 3 N 0/1');
  });

  it('a failed create does not stop later updates: the next show() retries (rebuild first, the page may exist)', async () => {
    const f = fakeBridge(StartUpPageCreateResult.invalid);
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(idle);
    assert.deepEqual(f.calls, ['create 1,5,4']);
    assert.equal(page.shown, null);
    await page.show({ ...idle, info: 'x' });
    assert.deepEqual(f.calls, ['create 1,5,4', 'rebuild 1,5,4'], 'the rebuild succeeded, so the page is up');
    assert.notEqual(page.shown, null);
    await page.show({ ...idle, info: 'y' });
    assert.equal(f.calls.at(-1), 'text 1 y 0/1');
  });

  it('a create that never answers times out, so show() resolves and the next show() retries', async () => {
    const calls: string[] = [];
    let hang = true;
    const bridge: PageBridge = {
      createStartUpPageContainer: (p) => {
        calls.push(`create ${p.textObject?.map((t) => t.containerID).join(',')}`);
        return hang ? new Promise(() => undefined) : Promise.resolve(StartUpPageCreateResult.success);
      },
      rebuildPageContainer: async () => false,
      textContainerUpgrade: async () => true,
    };
    const logs: string[] = [];
    const page = createGlassesPage(bridge, { ...opts({ t: 0 }, []), sleep: async () => undefined, log: (t) => logs.push(t) });
    await page.show(idle); // would hang forever without the timeout
    assert.equal(page.shown, null);
    assert.ok(logs.some((l) => l.includes('create timed out')));
    hang = false;
    await page.show(idle);
    assert.deepEqual(calls, ['create 1,5,4', 'create 1,5,4']);
    assert.notEqual(page.shown, null);
  });

  it('a create that throws is logged and retried later, never fatal', async () => {
    let n = 0;
    const bridge: PageBridge = {
      createStartUpPageContainer: async () => {
        n += 1;
        if (n === 1) throw new Error('ble gone');
        return StartUpPageCreateResult.success;
      },
      rebuildPageContainer: async () => false,
      textContainerUpgrade: async () => true,
    };
    const page = createGlassesPage(bridge, opts({ t: 0 }, []));
    await page.show(idle);
    assert.equal(page.shown, null);
    await page.show(idle);
    assert.notEqual(page.shown, null);
  });

  it('reset() (foreground enter) forgets the page and builds it again from the newest model', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(idle);
    await page.show({ ...idle, info: 'Song 2' });
    await page.reset();
    assert.deepEqual(f.calls, ['create 1,5,4', 'text 1 Song 2 0/6', 'rebuild 1,5,4']);
    assert.equal(page.shown?.find((c) => c.containerID === 1)?.content, 'Song 2');
    await page.show({ ...idle, info: 'Song 3' });
    assert.equal(f.calls.at(-1), 'text 1 Song 3 0/6');
  });

  it('reset() after a permanently refused page recovers once the glasses accept it', async () => {
    let accept = false;
    const calls: string[] = [];
    const bridge: PageBridge = {
      createStartUpPageContainer: async () => {
        calls.push('create');
        return accept ? StartUpPageCreateResult.success : StartUpPageCreateResult.outOfMemory;
      },
      rebuildPageContainer: async () => {
        calls.push('rebuild');
        return accept;
      },
      textContainerUpgrade: async () => true,
    };
    const page = createGlassesPage(bridge, opts({ t: 0 }, []));
    await page.show(idle);
    await page.show(idle);
    assert.equal(page.shown, null);
    accept = true;
    await page.reset();
    assert.notEqual(page.shown, null);
  });

  it('an attempt that was in flight when reset() ran does not publish a stale page', async () => {
    let release: (v: StartUpPageCreateResult) => void = () => undefined;
    const calls: string[] = [];
    const bridge: PageBridge = {
      createStartUpPageContainer: () => new Promise<StartUpPageCreateResult>((r) => (release = r)),
      rebuildPageContainer: async () => {
        calls.push('rebuild');
        return true;
      },
      textContainerUpgrade: async () => true,
    };
    const page = createGlassesPage(bridge, opts({ t: 0 }, []));
    const first = page.show(idle);
    await new Promise((r) => setTimeout(r, 0));
    void page.reset();
    release(StartUpPageCreateResult.success);
    await first;
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(calls, ['rebuild'], 'the stale create result was dropped; the newest model went out by rebuild');
    assert.notEqual(page.shown, null);
  });
});

const cover = (id: string, side = 144): ArtModel => ({ id, data: new Uint8Array(side * side + 200), side });
const withArt: PageModel = { ...idle, info: '> Music Remote\nSong\nArtist\n01:23 / 04:56', art: cover('aa') };

describe('page layout with the album cover', () => {
  it('no cover: exactly the layout without art (no image container, text at the left edge)', () => {
    assert.deepEqual(containersFor({ ...idle, art: null }), containersFor(idle));
    assert.equal(imageFor(idle), null);
    assert.equal(layoutKey({ ...idle, art: null }), layoutKey(idle));
  });

  it('cover: a 144 x 144 image at (6, 6), the track text moved right of it, menu and clock unchanged', () => {
    assert.deepEqual(imageFor(withArt), { containerID: ART_ID, containerName: 'mrArt', xPosition: 6, yPosition: 6, width: 144, height: 144 });
    const info = containersFor(withArt)[0];
    assert.deepEqual([info.containerName, info.xPosition, info.yPosition, info.width, info.height, info.paddingLength], ['mrTrack', 156, 0, 377, 200, 6]);
    const plain = containersFor({ ...idle, menu: 'M' }).slice(1);
    assert.deepEqual(containersFor({ ...withArt, menu: 'M' }).slice(1), plain);
    const img = imageFor(withArt);
    assert.ok(img && img.yPosition + img.height < 155, 'the cover ends above the menu frame');
    assert.ok(img && img.xPosition + img.width < info.xPosition + info.paddingLength, 'the cover ends left of the text');
  });

  it('cover: long lines are cut with … to the narrower text width', () => {
    const long = 'A Much Longer Mock Track Title That Will Not Fit On One Glasses Line';
    const info = containersFor({ ...withArt, info: `> Music Remote\n${long}\nArtist` })[0];
    const lines = info.content.split('\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[0], '> Music Remote');
    assert.ok(lines[1].endsWith('…') && lines[1].length < long.length);
    assert.equal(lines[2], 'Artist');
  });

  it('cover on or off changes the layout key (a rebuild); a new artId does not', () => {
    assert.notEqual(layoutKey(withArt), layoutKey(idle));
    assert.equal(layoutKey(withArt), layoutKey({ ...withArt, art: cover('bb') }));
  });

  it('the cover lies inside the display and inside the SDK image limits for every menu/clock combination', () => {
    for (const menu of [null, 'm']) for (const clock of [null, 'c']) {
      const m = { ...withArt, menu, clock };
      const img = imageFor(m);
      assert.ok(img && img.width >= 20 && img.width <= 288 && img.height >= 20 && img.height <= 144);
      for (const c of [...containersFor(m), ...(img ? [img] : [])]) {
        assert.ok(c.xPosition >= 0 && c.yPosition >= 0 && c.xPosition + c.width <= DISPLAY_W && c.yPosition + c.height <= DISPLAY_H);
      }
      assert.ok(containersFor(m).length + 1 <= 12, 'at most 12 containers');
    }
  });
});

describe('glasses page with the album cover', () => {
  it('create carries the image container, then the cover is sent once', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(withArt);
    await page.show({ ...withArt, clock: '09:06' });
    assert.deepEqual(f.calls, ['create 1,5,4 img11 total4', `image 11 mrArt ${144 * 144 + 200}`, 'text 5 09:06 0/5']);
    assert.equal(page.artShown, 'aa');
  });

  it('a new artId on the same layout: one image send, no rebuild', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(withArt);
    await page.show({ ...withArt, art: cover('bb') });
    assert.deepEqual(f.calls.slice(2), [`image 11 mrArt ${144 * 144 + 200}`]);
    assert.equal(page.artShown, 'bb');
  });

  it('a rebuild (menu opens) has the image container and sends the cover again (a new page starts empty)', async () => {
    const f = fakeBridge();
    const now = { t: 0 };
    const page = createGlassesPage(f.bridge, opts(now, []));
    await page.show(withArt);
    now.t += 1000;
    await page.show({ ...withArt, menu: 'M' });
    assert.deepEqual(f.calls.slice(2), ['rebuild 1,5,2,3,4 img11 total6', `image 11 mrArt ${144 * 144 + 200}`]);
  });

  it('the cover goes away: one rebuild without the image container, no image send', async () => {
    const f = fakeBridge();
    const now = { t: 0 };
    const page = createGlassesPage(f.bridge, opts(now, []));
    await page.show(withArt);
    now.t += 1000;
    await page.show({ ...withArt, art: null });
    assert.deepEqual(f.calls.slice(2), ['rebuild 1,5,4']);
    assert.equal(page.artShown, null);
  });

  it('no cover: no image call at all (as before)', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(idle);
    await page.show({ ...idle, info: 'x' });
    assert.ok(!f.calls.some((c) => c.startsWith('image')));
  });

  it('a refused image send is logged and not retried on every redraw; the next build tries again', async () => {
    const f = fakeBridge(StartUpPageCreateResult.success, ImageRawDataUpdateResult.sendFailed);
    const logs: string[] = [];
    const now = { t: 0 };
    const page = createGlassesPage(f.bridge, { ...opts(now, []), log: (t: string) => logs.push(t) });
    await page.show(withArt);
    await page.show({ ...withArt, clock: '09:06' });
    await page.show({ ...withArt, clock: '09:07' });
    assert.equal(f.calls.filter((c) => c.startsWith('image')).length, 1);
    assert.ok(logs.some((l) => l.includes('glasses art aa') && l.includes('sendFailed')));
    now.t += 1000;
    await page.show({ ...withArt, menu: 'M' });
    assert.equal(f.calls.filter((c) => c.startsWith('image')).length, 2);
  });

  it('an image send that never answers times out; later updates still go out', async () => {
    const calls: string[] = [];
    const bridge: PageBridge = {
      createStartUpPageContainer: async () => StartUpPageCreateResult.success,
      rebuildPageContainer: async () => true,
      textContainerUpgrade: async (u) => {
        calls.push(`text ${u.content}`);
        return true;
      },
      updateImageRawData: () => new Promise(() => undefined),
    };
    const logs: string[] = [];
    const page = createGlassesPage(bridge, { ...opts({ t: 0 }, []), sleep: async () => undefined, log: (t: string) => logs.push(t) });
    await page.show(withArt);
    assert.ok(logs.some((l) => l.includes('timed out')));
    await page.show({ ...withArt, clock: '10:00' });
    assert.deepEqual(calls, ['text 10:00']);
  });

  it('reset() rebuilds with the image container and sends the cover again', async () => {
    const f = fakeBridge();
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(withArt);
    await page.reset();
    assert.deepEqual(f.calls.slice(2), ['rebuild 1,5,4 img11 total4', `image 11 mrArt ${144 * 144 + 200}`]);
  });
});

describe('menu text', () => {
  it('glyphs: filled when highlighted, play/pause follows the playing state', () => {
    assert.equal(glyph('playpause', true, true), '■');
    assert.equal(glyph('playpause', false, true), '□');
    assert.equal(glyph('playpause', true, false), '▶');
    assert.equal(glyph('playpause', false, false), '▷');
    assert.equal(glyph('minimize', true, false), '━');
    assert.equal(menuLine(0, false, false).split(WIDE_SPACE).length, 9);
  });

  it('volume column: 9 rows top to bottom, half-row steps', () => {
    assert.equal(volumeColumn(15, 15, 9), Array(9).fill('█').join('\n'));
    assert.equal(volumeColumn(0, 15, 9), Array(9).fill(WIDE_SPACE).join('\n'));
    assert.equal(volumeColumn(1, 18, 9), [...Array(8).fill(WIDE_SPACE), '▒'].join('\n'));
    assert.equal(volumeColumn(5, 0, 9), Array(9).fill(WIDE_SPACE).join('\n'));
    assert.equal(volumeColumn(99, 10, 2), '█\n█');
  });

  it('times: mm:ss, h:mm:ss for tracks of an hour or more', () => {
    assert.equal(playTime(83000, false), '01:23');
    assert.equal(playTime(3_723_000, true), '1:02:03');
    assert.equal(minimalText(83000, 215000, true), '01:23 / 03:35');
    assert.equal(minimalText(60_000, 4_000_000, true), '0:01:00 / 1:06:40');
    assert.equal(minimalText(999_999, 215000, true), '03:35 / 03:35');
  });
});
