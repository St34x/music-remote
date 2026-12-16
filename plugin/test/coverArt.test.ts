import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { autoLevels, coverImage, cropSquare, dither, levelsToGray8, resizeArea, toGray } from '../src/coverArt.ts';
import type { Gray, Rgba } from '../src/coverArt.ts';
import { adler32, crc32, grayPng, zlibStored } from '../src/png.ts';
import { defaultSettings } from '../src/config.ts';

const gray = (width: number, height: number, f: (x: number, y: number) => number): Gray => {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = f(x, y);
  return { data, width, height };
};
const rgba = (width: number, height: number, f: (x: number, y: number) => [number, number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(f(x, y), (y * width + x) * 4);
  return { data, width, height };
};
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length;

/** Decode the PNG we write (8-bit grey, filter 0, one IDAT) back to pixels with Node's zlib. */
function decodePng(png: Uint8Array): { width: number; height: number; depth: number; type: number; pixels: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  let ihdr: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (;;) {
    const len = view.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const data = png.subarray(o + 8, o + 8 + len);
    assert.equal(view.getUint32(o + 8 + len), crc32(png.subarray(o + 4, o + 8 + len)), `${type} CRC`);
    if (type === 'IHDR') ihdr = data;
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
    if (type === 'IEND') break;
  }
  assert.equal(o, png.length, 'nothing after IEND');
  const h = new DataView((ihdr as Uint8Array).buffer, (ihdr as Uint8Array).byteOffset);
  const width = h.getUint32(0);
  const height = h.getUint32(4);
  const raw = inflateSync(Buffer.concat(idat));
  assert.equal(raw.length, height * (width + 1));
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (width + 1)], 0, 'filter type 0');
    pixels.set(raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1)), y * width);
  }
  return { width, height, depth: h.getUint8(8), type: h.getUint8(9), pixels };
}

describe('cover: grey, crop, resize', () => {
  it('grey uses Rec. 601 luma; transparent pixels are black (off on the glasses)', () => {
    const g = toGray(rgba(5, 1, (x) => [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 255, 255], [255, 255, 255, 0]][x] as [number, number, number, number]));
    assert.deepEqual(Array.from(g.data, (v) => Math.round(v * 10) / 10), [76.2, 149.7, 29.1, 255, 0]);
  });

  it('crop keeps the centred square of a landscape and of a portrait image', () => {
    const land = cropSquare(gray(6, 2, (x) => x));
    assert.deepEqual([land.width, land.height, ...land.data], [2, 2, 2, 3, 2, 3]);
    const port = cropSquare(gray(2, 5, (_x, y) => y));
    assert.deepEqual([port.width, port.height, ...port.data], [2, 2, 1, 1, 2, 2]);
    const square = cropSquare(gray(3, 3, (x, y) => x + 3 * y));
    assert.deepEqual([...square.data], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('area resize averages the covered source pixels, keeps a flat image flat, also upscales', () => {
    const down = resizeArea(gray(4, 4, (x, y) => (x < 2 ? 0 : 100) + (y < 2 ? 0 : 20)), 2, 2);
    assert.deepEqual([...down.data], [0, 100, 20, 120]);
    const third = resizeArea(gray(3, 1, (x) => [0, 30, 90][x]), 2, 1);
    assert.deepEqual(Array.from(third.data, Math.round), [10, 70]); // 0+15 over 1.5, 15+90 over 1.5
    const flat = resizeArea(gray(7, 5, () => 42), 3, 4);
    assert.ok(flat.data.every((v) => Math.abs(v - 42) < 1e-3));
    const up = resizeArea(gray(2, 2, (x) => x * 255), 4, 4);
    assert.deepEqual([up.width, up.height], [4, 4]);
    assert.deepEqual(Array.from(up.data.subarray(0, 4), Math.round), [0, 0, 255, 255]);
  });
});

describe('cover: auto levels and dither', () => {
  it('auto levels stretch the used range to 0..255 and leave a flat image alone', () => {
    const g = autoLevels(gray(100, 1, (x) => 50 + x), 0.01);
    assert.ok(Math.min(...g.data) === 0 && Math.max(...g.data) === 255);
    const flat = gray(4, 4, () => 77);
    assert.equal(autoLevels(flat, 0.01), flat);
  });

  it('auto levels clip the given share of outliers at both ends', () => {
    const g = autoLevels(gray(100, 1, (x) => (x === 0 ? 0 : x === 99 ? 255 : 100 + x)), 0.02);
    assert.equal(g.data[0], 0);
    assert.equal(g.data[99], 255);
    assert.ok(g.data[50] > 0 && g.data[50] < 255);
  });

  for (const mode of ['floyd-steinberg', 'ordered', 'none'] as const) {
    it(`${mode}: level indexes stay in 0..15; exact level values pass unchanged`, () => {
      const levels = dither(gray(16, 4, (x) => x * 17), 16, mode);
      assert.ok(levels.every((v) => v >= 0 && v <= 15));
      if (mode !== 'ordered') assert.deepEqual([...levels.subarray(0, 16)], [...Array(16).keys()]);
    });
  }

  it('Floyd-Steinberg keeps the mean brightness of a grey between two levels (no banding to one level)', () => {
    const g = gray(32, 32, () => 8 * 17 + 8.5); // half way between level 8 and 9
    const fs = dither(g, 16, 'floyd-steinberg');
    assert.ok(Math.abs(mean(fs) - 8.5) < 0.05, `mean ${mean(fs)}`);
    assert.ok(fs.some((v) => v === 8) && fs.some((v) => v === 9));
    const plain = dither(g, 16, 'none');
    assert.ok(plain.every((v) => v === plain[0]), 'plain rounding gives a single level');
  });

  it('ordered dither keeps the mean of a mid grey too', () => {
    const od = dither(gray(16, 16, () => 3 * 17 + 8.5), 16, 'ordered');
    assert.ok(Math.abs(mean(od) - 3.5) < 0.1, `mean ${mean(od)}`);
  });

  it('level indexes map to the exact 8-bit steps of 16 levels (0, 17, ..., 255)', () => {
    assert.deepEqual([...levelsToGray8(new Uint8Array([0, 1, 7, 15]), 16)], [0, 17, 119, 255]);
  });
});

describe('cover: PNG and the whole pipeline', () => {
  it('CRC-32 and Adler-32 match known values', () => {
    const abc = new TextEncoder().encode('123456789');
    assert.equal(crc32(abc), 0xcbf43926);
    assert.equal(adler32(new TextEncoder().encode('Wikipedia')), 0x11e60398);
  });

  it('stored zlib streams inflate back, also across the 65535-byte block limit', () => {
    const big = Uint8Array.from({ length: 70000 }, (_v, i) => (i * 7) & 255);
    assert.deepEqual(new Uint8Array(inflateSync(zlibStored(big))), big);
    assert.equal(inflateSync(zlibStored(new Uint8Array(0))).length, 0);
  });

  it('the PNG is 8-bit greyscale and decodes to the same pixels', () => {
    const px = Uint8Array.from({ length: 6 * 3 }, (_v, i) => i * 14);
    const d = decodePng(grayPng(px, 6, 3));
    assert.deepEqual([d.width, d.height, d.depth, d.type], [6, 3, 8, 0]);
    assert.deepEqual(d.pixels, px);
    assert.throws(() => grayPng(px, 5, 3), /18 bytes for 5x3/);
  });

  it('a landscape colour cover becomes a 144 x 144 PNG on the 16 grey levels, full contrast', () => {
    const img = rgba(300, 200, (x, y) => [x % 256, y, 128, 255]);
    const png = coverImage(img, defaultSettings.glassesArt);
    const d = decodePng(png);
    assert.deepEqual([d.width, d.height], [144, 144]);
    assert.ok(d.pixels.every((v) => v % 17 === 0), 'only exact 4-bit levels');
    assert.equal(Math.min(...d.pixels), 0);
    assert.equal(Math.max(...d.pixels), 255);
    assert.ok(png.length < 22000, `${png.length} bytes`);
  });

  it('gray8 format: raw side x side bytes, no file header', () => {
    const out = coverImage(rgba(50, 50, () => [200, 200, 200, 255]), { ...defaultSettings.glassesArt, side: 40, format: 'gray8' });
    assert.equal(out.length, 1600);
    assert.ok(out.every((v) => v % 17 === 0));
  });

  it('the default size fits the SDK image container limits (20..288 wide, 20..144 high)', () => {
    const s = defaultSettings.glassesArt.side;
    assert.ok(s >= 20 && s <= 144);
    assert.equal(defaultSettings.glassesArt.levels, 16);
  });
});
