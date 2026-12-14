#!/usr/bin/env node
// Store-review guard: every http(s)/ws(s) URL string in the built plugin (dist/) must be on the
// app.json network whitelist (reviewers scan the bundle and flag any other URL, even if it is never
// called). The one exception is LINKS: exact addresses the page only hands to the system browser
// (window.open / copy to the clipboard), never fetched by the plugin; any other URL on that host
// still fails. Usage: node scripts/check-dist.mjs [dist-dir] [app.json]; exit 1 on a foreign URL.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const URL_RE = /\b(?:https?|wss?):\/\/[^\s"'`<>)\\]+/gi;

/** Links opened in the system browser (phone page Settings > Download helper), exact match only. */
export const LINKS = ['https://st34x.github.io/music-remote/helper/music-remote-helper.apk'];

/** URLs in text whose origin is not in the whitelist (full origins, e.g. http://127.0.0.1:28901) and that are not one of `links`. */
export function foreignUrls(text, whitelist, links = []) {
  const allowed = new Set(whitelist.map((w) => w.replace(/\/+$/, '').toLowerCase()));
  const exact = new Set(links);
  const out = [];
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0];
    const origin = /^[a-z]+:\/\/[^/?#]+/i.exec(url)?.[0].toLowerCase() ?? url;
    if (!allowed.has(origin) && !exact.has(url)) out.push(url);
  }
  return out;
}

export function whitelistOf(manifest) {
  return (manifest.permissions ?? []).filter((p) => p.name === 'network').flatMap((p) => p.whitelist ?? []);
}

export function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** [{file, url}] for every foreign URL under dir. */
export function scanDir(dir, whitelist, links = []) {
  return walk(dir).flatMap((file) => foreignUrls(readFileSync(file, 'utf8'), whitelist, links).map((url) => ({ file, url })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dist = process.argv[2] ?? 'dist';
  const manifest = JSON.parse(readFileSync(process.argv[3] ?? 'app.json', 'utf8'));
  const whitelist = whitelistOf(manifest);
  const bad = scanDir(dist, whitelist, LINKS);
  if (bad.length) {
    for (const b of bad) console.error(`foreign URL in ${b.file}: ${b.url}`);
    process.exit(1);
  }
  console.log(`dist ok: no URL outside the whitelist (${whitelist.join(', ')}) besides the browser link(s) ${LINKS.join(', ')}`);
}
