import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTokenStore } from '../src/tokenStore.ts';
import type { AsyncStore, SyncStore } from '../src/tokenStore.ts';

const KEY = 'bridgeToken';

function sdkStore(initial: Record<string, string> = {}, opts: { failGet?: boolean; failSet?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  const store: AsyncStore = {
    getLocalStorage: async (k) => {
      if (opts.failGet) throw new Error('get failed');
      return data.get(k) ?? '';
    },
    setLocalStorage: async (k, v) => {
      if (opts.failSet) return false;
      data.set(k, v);
      return true;
    },
  };
  return { store, data };
}

function webStore(initial: Record<string, string> = {}, broken = false) {
  const data = new Map(Object.entries(initial));
  const store: SyncStore = {
    getItem: (k) => {
      if (broken) throw new Error('denied');
      return data.get(k) ?? null;
    },
    setItem: (k, v) => {
      if (broken) throw new Error('denied');
      data.set(k, v);
    },
  };
  return { store, data };
}

describe('token store', () => {
  it('save writes the SDK store and window.localStorage; load returns it', async () => {
    const sdk = sdkStore();
    const web = webStore();
    const ts = createTokenStore(KEY, sdk.store, web.store);
    assert.equal(await ts.save('tok'), true);
    assert.equal(sdk.data.get(KEY), 'tok');
    assert.equal(web.data.get(KEY), 'tok');
    assert.equal(await createTokenStore(KEY, sdk.store, web.store).load(), 'tok', 'survives a restart');
  });

  it('falls back to window.localStorage when the SDK store is empty, and copies it back', async () => {
    const sdk = sdkStore();
    const web = webStore({ [KEY]: 'old' });
    assert.equal(await createTokenStore(KEY, sdk.store, web.store).load(), 'old');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(sdk.data.get(KEY), 'old');
  });

  it('works with only one store available', async () => {
    const onlyWeb = createTokenStore(KEY, null, webStore().store);
    assert.equal(await onlyWeb.save('a'), true);
    assert.equal(await onlyWeb.load(), 'a');
    const sdk = sdkStore();
    const onlySdk = createTokenStore(KEY, sdk.store, null);
    assert.equal(await onlySdk.save('b'), true);
    assert.equal(await onlySdk.load(), 'b');
  });

  it('reports failure only when no store took the token; never throws', async () => {
    const none = createTokenStore(KEY, null, null);
    assert.equal(await none.save('x'), false);
    assert.equal(await none.load(), '');
    const broken = createTokenStore(KEY, sdkStore({}, { failGet: true, failSet: true }).store, webStore({}, true).store);
    assert.equal(await broken.save('x'), false);
    assert.equal(await broken.load(), '');
    const half = createTokenStore(KEY, sdkStore({}, { failSet: true }).store, webStore().store);
    assert.equal(await half.save('x'), true);
  });
});
