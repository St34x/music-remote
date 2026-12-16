// Fetch the helper's album art and decode it to RGBA in the WebView (the conversion for the
// glasses is pure, see coverArt.ts). DOM glue: fetch, <img> decode, canvas.
import type { Rgba } from './coverArt.ts';

/** GET the image (a 404 no-art or any other non-2xx rejects) and decode it to RGBA pixels. */
export async function loadRgba(url: string): Promise<Rgba> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const src = URL.createObjectURL(await r.blob()); // same-origin blob: the canvas stays readable
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (width === 0 || height === 0) throw new Error('empty image');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d canvas');
    ctx.drawImage(img, 0, 0);
    return { data: ctx.getImageData(0, 0, width, height).data, width, height };
  } finally {
    URL.revokeObjectURL(src);
  }
}
