// Album cover for the glasses image container: RGBA -> grey -> centre square -> resize -> auto
// levels -> dither to the display's grey levels -> bytes in the SDK's image format. Pure: no SDK, no
// DOM (the WebView decodes the fetched image to RGBA, see artFetch.ts).
import { grayPng } from './png.ts';

export type Rgba = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
/** One grey value (0..255, may be fractional) per pixel, row by row. */
export type Gray = { data: Float32Array; width: number; height: number };
export type Dither = 'floyd-steinberg' | 'ordered' | 'none';
export type ArtFormat = 'png' | 'gray8';

export type CoverOptions = {
  /** Side of the square image container (px). */
  side: number;
  /** Grey levels of the display (G2: 16). */
  levels: number;
  dither: Dither;
  /** Share of the darkest and of the brightest pixels clipped by the auto levels (0..0.5). */
  clip: number;
  format: ArtFormat;
};

/**
 * Luma (Rec. 601 weights). Transparent pixels count as black: on the glasses black is "off", so a
 * transparent cover area stays dark instead of lighting up.
 */
export function toGray(img: Rgba): Gray {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const y = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    out[i] = (y * d[p + 3]) / 255;
  }
  return { data: out, width: img.width, height: img.height };
}

/** The centred square of side min(width, height); an odd leftover goes to the right / bottom. */
export function cropSquare(g: Gray): Gray {
  const side = Math.min(g.width, g.height);
  const x0 = Math.floor((g.width - side) / 2);
  const y0 = Math.floor((g.height - side) / 2);
  const out = new Float32Array(side * side);
  for (let y = 0; y < side; y++) out.set(g.data.subarray((y0 + y) * g.width + x0, (y0 + y) * g.width + x0 + side), y * side);
  return { data: out, width: side, height: side };
}

/** For each target cell: the source cells it covers and how much of each (area weights, sum 1). */
function weights(srcLen: number, dstLen: number): Array<Array<[number, number]>> {
  const scale = srcLen / dstLen;
  const out: Array<Array<[number, number]>> = [];
  for (let i = 0; i < dstLen; i++) {
    const a = i * scale;
    const b = a + scale;
    const cells: Array<[number, number]> = [];
    for (let s = Math.floor(a); s < Math.min(srcLen, Math.ceil(b)); s++) {
      const cover = Math.min(b, s + 1) - Math.max(a, s);
      if (cover > 0) cells.push([s, cover / scale]);
    }
    out.push(cells);
  }
  return out;
}

/** Area-average resize (box filter: each target pixel is the mean of the source area it covers). */
export function resizeArea(g: Gray, width: number, height: number): Gray {
  const wx = weights(g.width, width);
  const wy = weights(g.height, height);
  const rows = new Float32Array(width * g.height);
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (const [s, w] of wx[x]) v += g.data[y * g.width + s] * w;
      rows[y * width + x] = v;
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (const [s, w] of wy[y]) v += rows[s * width + x] * w;
      out[y * width + x] = v;
    }
  }
  return { data: out, width, height };
}

/** Grey value below which `share` of the pixels lie (256-bin histogram). */
function percentile(data: Float32Array, share: number): number {
  const hist = new Uint32Array(256);
  for (const v of data) hist[Math.max(0, Math.min(255, Math.round(v)))] += 1;
  const target = share * data.length;
  let seen = 0;
  for (let i = 0; i < 256; i++) {
    seen += hist[i];
    if (seen > target) return i;
  }
  return 255;
}

/**
 * Auto levels: stretch so that the darkest `clip` share of the pixels becomes 0 and the brightest
 * `clip` share 255. A flat image (no spread) is left as it is.
 */
export function autoLevels(g: Gray, clip: number): Gray {
  const lo = percentile(g.data, clip);
  const hi = percentile(g.data, 1 - clip);
  if (hi <= lo) return g;
  const k = 255 / (hi - lo);
  const out = g.data.map((v) => Math.max(0, Math.min(255, (v - lo) * k)));
  return { data: out, width: g.width, height: g.height };
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Level index (0..levels-1) per pixel. Floyd-Steinberg error diffusion, 4x4 Bayer, or plain rounding. */
export function dither(g: Gray, levels: number, mode: Dither): Uint8Array {
  const step = 255 / (levels - 1);
  const { width: w, height: h } = g;
  const out = new Uint8Array(w * h);
  const buf = Float32Array.from(g.data);
  const quant = (v: number): number => Math.max(0, Math.min(levels - 1, Math.round(v / step)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mode === 'ordered') {
        out[i] = quant(buf[i] + ((BAYER4[(y % 4) * 4 + (x % 4)] + 0.5) / 16 - 0.5) * step);
        continue;
      }
      out[i] = quant(buf[i]);
      if (mode === 'none') continue;
      const err = buf[i] - out[i] * step;
      if (x + 1 < w) buf[i + 1] += (err * 7) / 16;
      if (y + 1 < h) {
        if (x > 0) buf[i + w - 1] += (err * 3) / 16;
        buf[i + w] += (err * 5) / 16;
        if (x + 1 < w) buf[i + w + 1] += err / 16;
      }
    }
  }
  return out;
}

/** Level indexes -> 8-bit grey values on the exact level steps (16 levels: 0, 17, ..., 255). */
export function levelsToGray8(idx: Uint8Array, levels: number): Uint8Array {
  return idx.map((v) => Math.round((v * 255) / (levels - 1)));
}

/** The whole pipeline: decoded cover -> bytes for `updateImageRawData` (side x side). */
export function coverImage(img: Rgba, o: CoverOptions): Uint8Array {
  const square = cropSquare(toGray(img));
  const small = autoLevels(resizeArea(square, o.side, o.side), o.clip);
  const gray8 = levelsToGray8(dither(small, o.levels, o.dither), o.levels);
  return o.format === 'png' ? grayPng(gray8, o.side, o.side) : gray8;
}
