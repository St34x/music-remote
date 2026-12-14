import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { foreignUrls, LINKS, scanDir, whitelistOf } from '../scripts/check-dist.mjs';
import { defaultSettings } from '../src/config.ts';

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const manifest = JSON.parse(readFileSync(root('app.json'), 'utf8'));
const WHITELIST = ['http://127.0.0.1:28901'];
const APK = 'https://st34x.github.io/music-remote/helper/music-remote-helper.apk';

describe('store manifest', () => {
  it('network whitelist is exactly the helper origin', () => {
    assert.deepEqual(whitelistOf(manifest), WHITELIST);
    assert.deepEqual(
      manifest.permissions.map((p: { name: string }) => p.name),
      ['network'],
      'only permissions that are used',
    );
  });

  it('name is at most 20 characters and does not contain "Even"', () => {
    assert.ok(manifest.name.length <= 20);
    assert.ok(!/even/i.test(manifest.name));
    assert.ok(!/even/i.test(manifest.package_id));
  });

  it('permission description is 1..300 characters and says no internet', () => {
    const desc: string = manifest.permissions[0].desc;
    assert.ok(desc.length >= 1 && desc.length <= 300);
    assert.match(desc, /No internet/);
  });
});

describe('foreign URL scan', () => {
  it('flags URLs outside the whitelist, ignores the whitelisted origin with any path', () => {
    const text = 'a "http://127.0.0.1:28901/v1/state" b `http://localhost:28901/x` c https://example.com/p?q=1 d ws://127.0.0.1:8766';
    assert.deepEqual(foreignUrls(text, WHITELIST), ['http://localhost:28901/x', 'https://example.com/p?q=1', 'ws://127.0.0.1:8766']);
    assert.deepEqual(foreignUrls('http://127.0.0.1:28901', WHITELIST), []);
    assert.deepEqual(foreignUrls('http://127.0.0.1:289011/x', WHITELIST), ['http://127.0.0.1:289011/x'], 'port prefix is not a match');
  });

  it('the browser link exception is one exact address: the helper APK, the same as the setting', () => {
    assert.deepEqual(LINKS, [APK]);
    assert.equal(defaultSettings.phone.helperApkUrl, APK);
    assert.deepEqual(foreignUrls(`"${APK}"`, WHITELIST, LINKS), []);
    const near = ['https://st34x.github.io/music-remote/', `${APK}?x=1`, 'https://st34x.github.io/other.apk'];
    assert.deepEqual(foreignUrls(near.join(' '), WHITELIST, LINKS), near, 'other addresses on that host still fail');
  });

  it('the plugin sources contain no URL besides the whitelisted origin and the browser link', () => {
    assert.deepEqual(scanDir(root('src'), WHITELIST, LINKS), []);
    assert.deepEqual(
      scanDir(root('src'), WHITELIST).map((x: { url: string }) => x.url),
      [APK],
      'the APK link appears once (src/config.ts) and nowhere else',
    );
  });

  it('the built bundle (dist/, when built) contains no URL besides the whitelisted origin and the browser link', (t) => {
    if (!existsSync(root('dist'))) return t.skip('dist/ not built; npm run build runs the same check');
    assert.deepEqual(scanDir(root('dist'), WHITELIST, LINKS), []);
  });
});
