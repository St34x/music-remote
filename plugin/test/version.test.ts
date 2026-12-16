import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLUGIN_VERSION, SDK_VERSION } from '../src/version.ts';
import { APP_NAME } from '../src/layout.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));

describe('version facts', () => {
  it('the glasses header is the display name from app.json', () => {
    assert.equal(read('app.json').name, APP_NAME);
  });

  it('plugin version matches package.json and app.json', () => {
    assert.equal(read('package.json').version, PLUGIN_VERSION);
    assert.equal(read('app.json').version, PLUGIN_VERSION);
  });

  it('SDK version matches the pinned dependency and the manifest floor', () => {
    assert.equal(read('package.json').dependencies['@evenrealities/even_hub_sdk'], SDK_VERSION);
    assert.equal(read('app.json').min_sdk_version, SDK_VERSION);
  });
});
