import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { StartUpPageCreateResult } from '@evenrealities/even_hub_sdk';
import { changedTexts, containersFor, layoutKey } from '../src/pageLayout.ts';
import type { PageModel } from '../src/pageLayout.ts';
import { createGlassesPage } from '../src/glassesPage.ts';
import type { PageBridge } from '../src/glassesPage.ts';
import { glyph, menuLine, minimalText, playTime, volumeColumn, WIDE_SPACE } from '../src/menu.ts';

const idle: PageModel = { info: 'Song', menu: null, clock: '09:05', volume: null };

describe('page layout (positions as in the reference)', () => {
  it('idle: info, clock and the off-screen capture area; only capture takes input', () => {
    const c = containersFor(idle);
    assert.deepEqual(c.map((x) => [x.containerID, x.containerName]), [[1, 'mrTrack'], [5, 'mrClock'], [4, 'mrInput']]);
    assert.deepEqual(c.map((x) => x.isEventCapture), [0, 0, 1]);
    const info = c[0];
    assert.deepEqual([info.xPosition, info.yPosition, info.width, info.height, info.paddingLength], [0, 0, 533, 200, 6]);
    const cap = c[2];
    assert.deepEqual([cap.xPosition, cap.yPosition, cap.width, cap.height, cap.content], [0, 290, 576, 288, ' ']);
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
    assert.deepEqual([c[2].xPosition, c[2].yPosition, c[2].width, c[2].height], [535, 20, 33, 300]);
    assert.ok(containersFor({ info: 'x', menu: 'm', clock: 'c', volume: 'v' }).length <= 8);
  });

  it('layout key changes only with the set of parts; changed texts are found by id', () => {
    assert.equal(layoutKey(idle), layoutKey({ ...idle, info: 'other', clock: '10:00' }));
    assert.notEqual(layoutKey(idle), layoutKey({ ...idle, menu: 'm' }));
    const diff = changedTexts(containersFor(idle), containersFor({ ...idle, clock: '09:06' }));
    assert.deepEqual(diff.map((c) => c.containerName), ['mrClock']);
  });
});

function fakeBridge(createResult = StartUpPageCreateResult.success) {
  const calls: string[] = [];
  const bridge: PageBridge = {
    createStartUpPageContainer: async (p) => {
      calls.push(`create ${p.textObject?.map((t) => t.containerID).join(',')}`);
      return createResult;
    },
    rebuildPageContainer: async (p) => {
      calls.push(`rebuild ${p.textObject?.map((t) => t.containerID).join(',')}`);
      return true;
    },
    textContainerUpgrade: async (u) => {
      calls.push(`text ${u.containerID} ${u.content} ${u.contentOffset}/${u.contentLength}`);
      return true;
    },
  };
  return { bridge, calls };
}

function opts(now: { t: number }, slept: number[]) {
  return {
    rebuildSpacingMs: 400,
    rebuildTimeoutMs: 4000,
    textTimeoutMs: 3000,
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

  it('a failed create stops all later updates', async () => {
    const f = fakeBridge(StartUpPageCreateResult.invalid);
    const page = createGlassesPage(f.bridge, opts({ t: 0 }, []));
    await page.show(idle);
    await page.show({ ...idle, info: 'x' });
    assert.equal(f.calls.length, 1);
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
