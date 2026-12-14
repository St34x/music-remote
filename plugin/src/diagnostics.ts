// Phone-side diagnostics: environment facts and three checks against the helper origin only (the
// one origin in the app.json whitelist; the store build must not contain any other URL). Pure apart
// from the injected fetch and clock; the Diagnostics page (diagPage.ts) only shows the text. The token
// is never printed (`t=<hidden>`).
import type { FetchLike } from './bridgeClient.ts';

export type DiagTargets = { helperBaseUrl: string };

export type Probe = { id: string; label: string; url: string; init: RequestInit; showBody: boolean };

/** status set = an HTTP answer arrived; error set = fetch threw. */
export type ProbeResult = { id: string; label: string; status?: number; error?: string; body?: string; ms: number };

export type ProbeDeps = { fetchImpl: FetchLike; timeoutMs: number; now: () => number };

export type EnvInfo = {
  href: string;
  origin: string;
  userAgent: string;
  secureContext: boolean;
  pluginVersion: string;
  sdkVersion: string;
  bridge: boolean;
  deviceModel: string;
  tokenSet: boolean;
  /** What the WebView reports for prefers-color-scheme. */
  colorScheme: 'dark' | 'light';
};

const BODY_CHARS = 80;

export function buildProbes(s: DiagTargets, token: string): Probe[] {
  const base = s.helperBaseUrl;
  const get: RequestInit = { method: 'GET' };
  return [
    { id: 'a', label: `GET ${base}/v1/health, no headers`, url: `${base}/v1/health`, init: get, showBody: true },
    {
      id: 'b',
      label: `GET ${base}/v1/state + X-Bridge-Token header (preflighted)`,
      url: `${base}/v1/state`,
      init: { method: 'GET', headers: { 'X-Bridge-Token': token } },
      showBody: false,
    },
    {
      id: 'c',
      label: `GET ${base}/v1/state?t=<hidden>, no headers`,
      url: `${base}/v1/state?t=${encodeURIComponent(token)}`,
      init: get,
      showBody: false,
    },
  ];
}

export async function runProbe(p: Probe, deps: ProbeDeps): Promise<ProbeResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), deps.timeoutMs);
  const start = deps.now();
  try {
    const r = await deps.fetchImpl(p.url, { ...p.init, signal: ctrl.signal, cache: 'no-store' });
    const body = p.showBody ? (await r.text().catch(() => '')).slice(0, BODY_CHARS) : undefined;
    return { id: p.id, label: p.label, status: r.status, body, ms: deps.now() - start };
  } catch (e) {
    const error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    return { id: p.id, label: p.label, error, ms: deps.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

/** Run the probes one after another (their timings must not overlap). */
export async function runChecks(probes: Probe[], deps: ProbeDeps): Promise<ProbeResult[]> {
  const out: ProbeResult[] = [];
  for (const p of probes) out.push(await runProbe(p, deps));
  return out;
}

export function formatResult(r: ProbeResult): string {
  const outcome = r.status === undefined ? r.error : `HTTP ${r.status}${r.body ? ` ${r.body}` : ''}`;
  return `(${r.id}) ${r.label} -> ${outcome} [${r.ms} ms]`;
}

function cVerdict(c: ProbeResult): string {
  if (c.status === 200) return '(c) token in the query works: this is how the plugin talks to the helper';
  if (c.status === 401) return '(c) 401: wrong token, or the helper is older than simple mode';
  if (c.status !== undefined) return `(c) helper answered HTTP ${c.status}`;
  return '(c) failed while (a) works: the app blocks the token call';
}

/** Plain-language reading of the results (by check id). */
export function verdict(results: ProbeResult[]): string[] {
  const by = new Map(results.map((r) => [r.id, r]));
  const a = by.get('a');
  if (!a || a.status === undefined) return ['(a) failed: helper not running, or the app blocks every loopback call'];
  const out = ['(a) helper answers a plain GET'];
  const c = by.get('c');
  if (c) out.push(cVerdict(c));
  return out;
}

export function envLines(e: EnvInfo): string[] {
  return [
    `plugin ${e.pluginVersion}, SDK ${e.sdkVersion}, Even app version: not exposed by the SDK (see user agent)`,
    `href: ${e.href}`,
    `origin: ${e.origin}`,
    `secure context: ${e.secureContext}`,
    `user agent: ${e.userAgent}`,
    `app bridge: ${e.bridge ? 'yes' : 'no'}, glasses model: ${e.deviceModel || 'unknown'}`,
    `token saved: ${e.tokenSet ? 'yes (not shown)' : 'no'}`,
    `color scheme: ${e.colorScheme}`,
  ];
}

/** Checks that got an HTTP 200 count as passed; null before the first run. */
export function summarize(results: ProbeResult[]): { failed: number; total: number } | null {
  if (results.length === 0) return null;
  return { failed: results.filter((r) => r.status !== 200).length, total: results.length };
}

/** Replace every form of the token in text (raw and URL-encoded). */
export function redact(text: string, token: string): string {
  if (!token) return text;
  return [token, encodeURIComponent(token)].reduce((t, v) => t.split(v).join('<hidden>'), text);
}

export function report(env: string[], results: ProbeResult[], token: string): string {
  const lines = [...env];
  if (results.length) lines.push('', ...results.map(formatResult), '', ...verdict(results));
  return redact(lines.join('\n'), token);
}
