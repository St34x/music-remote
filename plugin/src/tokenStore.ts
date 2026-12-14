// Pairing-token persistence. The Even app's SDK storage is the primary store; the WebView's own
// window.localStorage is a mirror, so the token survives when either one is unavailable or cleared.
// No SDK import and no DOM: both stores are injected.

export type AsyncStore = {
  getLocalStorage(key: string): Promise<string>;
  setLocalStorage(key: string, value: string): Promise<boolean>;
};

export type SyncStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type TokenStore = {
  /** SDK value first, then the WebView value (copied back into the SDK store when only it had one). */
  load(): Promise<string>;
  /** true when at least one store took the value. */
  save(token: string): Promise<boolean>;
};

export function createTokenStore(key: string, sdk: AsyncStore | null, local: SyncStore | null): TokenStore {
  function readLocal(): string {
    try {
      return local?.getItem(key) ?? '';
    } catch {
      return '';
    }
  }
  function writeLocal(token: string): boolean {
    try {
      if (!local) return false;
      local.setItem(key, token);
      return true;
    } catch {
      return false;
    }
  }
  async function writeSdk(token: string): Promise<boolean> {
    try {
      return sdk ? await sdk.setLocalStorage(key, token) : false;
    } catch {
      return false;
    }
  }
  return {
    async load(): Promise<string> {
      let fromSdk = '';
      try {
        fromSdk = (await sdk?.getLocalStorage(key)) ?? '';
      } catch {
        fromSdk = '';
      }
      if (fromSdk) {
        writeLocal(fromSdk);
        return fromSdk;
      }
      const fromLocal = readLocal();
      if (fromLocal) void writeSdk(fromLocal);
      return fromLocal;
    },
    async save(token: string): Promise<boolean> {
      const a = writeLocal(token);
      const b = await writeSdk(token);
      return a || b;
    },
  };
}
