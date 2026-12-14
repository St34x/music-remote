// All tunable values in one place (every limit or mode is a setting, not a literal in the logic).

export type Settings = {
  /** Origin of the helper app on the phone; must match the network whitelist in app.json. */
  helperBaseUrl: string;
  /** Poll interval while the helper answers (ms). */
  pollIntervalMs: number;
  /** Poll interval while the helper is unreachable (ms). */
  unreachableIntervalMs: number;
  /** Per-request timeout (ms). */
  requestTimeoutMs: number;
  /** Local progress tick between polls (ms). */
  tickIntervalMs: number;
  /** Max characters per glasses text line before truncation. */
  maxLineChars: number;
  /** Byte budget for the whole glasses text (the container limit is about 999 bytes). */
  maxTextBytes: number;
  /** Same gesture from the same source within this window is treated as one (ms); 0 = off. */
  gestureDedupMs: number;
  /** shutDownPageContainer mode: 0 = exit at once, 1 = let the system ask the user. */
  exitMode: number;
  /** Events kept in the phone-side log. */
  eventLogSize: number;
  /** Storage key for the pairing token (SDK storage, not window.localStorage). */
  tokenStorageKey: string;
  /** Diagnostics check (d): the helper port under a host name that is not in the app.json whitelist. */
  diagAltHostUrl: string;
  /** Diagnostics check (e): health URL of the community Media Bridge helper (not whitelisted). */
  diagMediaBridgeHealthUrl: string;
};

export const defaultSettings: Settings = {
  helperBaseUrl: 'http://127.0.0.1:28901',
  pollIntervalMs: 1000,
  unreachableIntervalMs: 5000,
  requestTimeoutMs: 2500,
  tickIntervalMs: 1000,
  maxLineChars: 34,
  maxTextBytes: 400,
  gestureDedupMs: 150,
  exitMode: 1,
  eventLogSize: 20,
  tokenStorageKey: 'bridgeToken',
  diagAltHostUrl: 'http://localhost:28901',
  diagMediaBridgeHealthUrl: 'http://127.0.0.1:8766/health',
};
