import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evenHubEventFromJson } from '@evenrealities/even_hub_sdk';
import { handleEvent, requestExit } from '../src/events.ts';
import type { EventDeps } from '../src/events.ts';
import { defaultSettings } from '../src/config.ts';

const ev = (type: string, jsonData: Record<string, unknown>) => evenHubEventFromJson({ type, jsonData });

function fakes() {
  const gestures: [string, string][] = [];
  const logs: string[] = [];
  let polls = 0;
  const deps: EventDeps = {
    ui: { onGesture: (g, input) => gestures.push([g, input]) },
    ctl: {
      pollNow: async () => {
        polls += 1;
      },
    },
    log: (t) => logs.push(t),
  };
  return { deps, gestures, logs, polls: () => polls };
}

describe('event handling', () => {
  it('the exit mode is 1 (system exit dialog), as the store review requires', () => {
    assert.equal(defaultSettings.exitMode, 1);
  });

  it('every gesture goes to the menu state machine with its input name, glasses and ring alike', () => {
    const f = fakes();
    for (const src of [1, 2, 3]) handleEvent(f.deps, ev('sysEvent', { eventType: 3, eventSource: src }));
    handleEvent(f.deps, ev('sysEvent', { eventSource: 2 }));
    handleEvent(f.deps, ev('textEvent', { containerID: 4, containerName: 'mrInput', eventType: 2 }));
    handleEvent(f.deps, ev('sysEvent', { eventType: 1, eventSource: 1 }));
    assert.deepEqual(f.gestures, [
      ['double-click', 'double-click/glasses-right sys:3'],
      ['double-click', 'double-click/ring sys:3'],
      ['double-click', 'double-click/glasses-left sys:3'],
      ['click', 'click/ring sys:0'],
      ['swipe-down', 'swipe-down/unknown text:2'],
      ['swipe-up', 'swipe-up/glasses-right sys:1'],
    ]);
  });

  it('a refused or failing exit request is logged, not thrown; the mode is passed through', async () => {
    const modes: (number | undefined)[] = [];
    const logs: string[] = [];
    const bridge = (r: Promise<boolean>) => ({
      shutDownPageContainer: (m?: number) => {
        modes.push(m);
        return r;
      },
    });
    requestExit(bridge(Promise.resolve(false)), 1, (t) => logs.push(t));
    requestExit(bridge(Promise.reject(new Error('boom'))), 1, (t) => logs.push(t));
    requestExit(bridge(Promise.resolve(true)), 1, (t) => logs.push(t));
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(modes, [1, 1, 1]);
    assert.ok(logs.some((l) => l.includes('refused')));
    assert.ok(logs.some((l) => l.includes('exit request failed')));
    assert.equal(logs.length, 2);
  });

  it('foreground enter triggers an immediate poll and is not a gesture', () => {
    const f = fakes();
    handleEvent(f.deps, ev('sysEvent', { eventType: 4, eventSource: 1 }));
    assert.equal(f.polls(), 1);
    assert.deepEqual(f.gestures, []);
  });

  it('foreground enter also asks for the glasses page to be rebuilt; gestures do not', () => {
    const f = fakes();
    let rebuilds = 0;
    f.deps.onForeground = () => {
      rebuilds += 1;
    };
    handleEvent(f.deps, ev('sysEvent', { eventType: 4, eventSource: 1 }));
    assert.equal(rebuilds, 1);
    handleEvent(f.deps, ev('sysEvent', { eventType: 0, eventSource: 1 }));
    assert.equal(rebuilds, 1);
  });

  it('host events the SDK cannot type reach the menu only as "other" (never a click), and are logged', () => {
    const f = fakes();
    handleEvent(f.deps, ev('sysEvent', {}));
    handleEvent(f.deps, ev('sysEvent', { systemExitReasonCode: 1 }));
    handleEvent(f.deps, ev('sysEvent', { eventType: 12, eventSource: 2 }));
    handleEvent(f.deps, ev('sysEvent', { eventType: 'GLASSES_SCREEN_OFF' }));
    assert.deepEqual(
      f.gestures.map(([g]) => g),
      ['other', 'other', 'other', 'other'],
    );
    assert.equal(f.logs.length, 4);
  });
});
