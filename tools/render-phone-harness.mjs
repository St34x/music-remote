#!/usr/bin/env node
// Self-contained render page for screenshots of the phone page: the built dist/ (CSS + JS inlined)
// plus the mock helper core running inside the page. fetch() and <img src> calls to the helper
// origin are answered by the in-page mock, so the page runs in a browser that cannot reach this
// host's loopback. Never shipped (not in dist/).
//
//   node tools/render-phone-harness.mjs plugin/dist out.html
//
// In the page: window.mockHelper = { core, setDown(bool) } (core.player.command(...), core.setMode(...)).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dist, out] = process.argv.slice(2);
const BASE = 'http://127.0.0.1:28901';
const assets = join(dist, 'assets');
const file = (ext) => join(assets, readdirSync(assets).find((f) => f.endsWith(ext)));
const css = readFileSync(file('.css'), 'utf8');
const app = readFileSync(file('.js'), 'utf8');
const core = readFileSync(new URL('./mock-helper-core.mjs', import.meta.url), 'utf8');

const TRACKS = [
  { title: 'Night Drive (Extended Mix)', artist: 'Aurora Lane', album: 'Neon Coast', dur: 215000, art: 0 },
  { title: 'Harbour Lights', artist: 'Aurora Lane', album: 'Neon Coast', dur: 198000, art: 1 },
  { title: 'Untitled Demo', artist: 'Unknown', album: '', dur: 61000, art: null },
];

const shim = `${core}
const BASE = ${JSON.stringify(BASE)};
const core = createMockCore({ token: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', tracks: ${JSON.stringify(TRACKS)}, pkg: 'com.google.android.apps.youtube.music' });
let down = false;
window.mockHelper = { core, setDown: (v) => { down = v; } };
// A blank page in the test browser has no clipboard API; the Even WebView may. In-memory stand-in
// so Paste / Copy render as on a phone that offers them.
if (!navigator.clipboard) {
  let clip = '';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async (t) => { clip = String(t); },
    readText: async () => clip,
  } });
}
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = String(input);
  if (!url.startsWith(BASE)) return realFetch(input, init);
  if (down) throw new TypeError('Failed to fetch');
  const headers = {};
  new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
  const a = core.handle({ method: init.method || 'GET', url: url.slice(BASE.length), headers, body: init.body ?? null });
  const empty = a.status === 204 || a.status === 304;
  return new Response(empty ? null : a.body, { status: a.status, headers: a.headers });
};
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', {
  configurable: true,
  get() { return src.get.call(this); },
  set(v) {
    let url = String(v);
    if (url.startsWith(BASE)) {
      const a = down ? { status: 0 } : core.handle({ method: 'GET', url: url.slice(BASE.length), headers: {}, body: null });
      url = a.status === 200 ? URL.createObjectURL(new Blob([a.body], { type: a.headers['Content-Type'] })) : 'data:,';
    }
    src.set.call(this, url);
  },
});
`;

let html = readFileSync(join(dist, 'index.html'), 'utf8');
html = html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`);
html = html.replace(/<script type="module"[^>]*><\/script>/, () => `<script type="module">${shim}</script>\n<script type="module">${app}</script>`);
writeFileSync(out, html);
console.log(`${out}: ${html.length} bytes`);
