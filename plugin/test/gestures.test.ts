import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evenHubEventFromJson } from '@evenrealities/even_hub_sdk';
import { actionFor, createDeduper, readInput } from '../src/gestures.ts';

// Events are built with the SDK's own parser from host-style JSON, as the bridge delivers them.
const ev = (type: string, jsonData: Record<string, unknown>) => evenHubEventFromJson({ type, jsonData });

describe('gesture -> command map', () => {
  it('click = toggle, swipe down = next, swipe up = prev, double click = exit', () => {
    assert.deepEqual(actionFor('click'), { kind: 'command', cmd: 'toggle' });
    assert.deepEqual(actionFor('swipe-down'), { kind: 'command', cmd: 'next' });
    assert.deepEqual(actionFor('swipe-up'), { kind: 'command', cmd: 'prev' });
    assert.deepEqual(actionFor('double-click'), { kind: 'exit' });
    assert.deepEqual(actionFor('long-press'), { kind: 'none' });
    assert.deepEqual(actionFor('other'), { kind: 'none' });
  });

  it('glasses and ring events map identically; source is kept', () => {
    const sources: [number, string][] = [
      [1, 'glasses-right'],
      [2, 'ring'],
      [3, 'glasses-left'],
    ];
    const types: [number, string][] = [
      [0, 'click'],
      [1, 'swipe-up'],
      [2, 'swipe-down'],
      [3, 'double-click'],
    ];
    for (const [src, srcName] of sources) {
      for (const [t, gesture] of types) {
        const input = readInput(ev('sysEvent', { eventType: t, eventSource: src }));
        assert.deepEqual(input, { gesture, source: srcName, raw: `sys:${t}` });
      }
    }
  });

  it('a click with eventType omitted (protobuf default 0) is a click', () => {
    assert.equal(readInput(ev('sysEvent', { eventSource: 2 }))?.gesture, 'click');
    assert.equal(readInput(ev('textEvent', { containerID: 1, containerName: 'main' }))?.gesture, 'click');
  });

  it('text container events (no source) map too', () => {
    const input = readInput(ev('textEvent', { containerID: 1, containerName: 'main', eventType: 2 }));
    assert.deepEqual(input, { gesture: 'swipe-down', source: 'unknown', raw: 'text:2' });
  });

  it('string event names from the host are understood', () => {
    const input = readInput(ev('sys_event', { eventType: 'SCROLL_TOP', eventSource: 'RING' }));
    assert.equal(input?.gesture, 'swipe-up');
    assert.equal(input?.source, 'ring');
  });

  it('lifecycle, IMU and long-press release events are not gestures', () => {
    for (const t of [4, 5, 6, 7, 8, 10]) assert.equal(readInput(ev('sysEvent', { eventType: t, eventSource: 1 })), null);
    assert.equal(readInput(ev('sysEvent', { eventType: 8, imuData: { x: 1, y: 2, z: 3 } })), null);
    assert.equal(readInput({}), null);
  });

  it('dedupe drops the same gesture+source inside the window only', () => {
    let t = 0;
    const d = createDeduper(150, () => t);
    const click = { gesture: 'click' as const, source: 'ring' as const, raw: '' };
    assert.equal(d(click), true);
    t = 100;
    assert.equal(d(click), false);
    t = 400;
    assert.equal(d(click), true);
    t = 410;
    assert.equal(d({ ...click, source: 'glasses-right' }), true);
    const off = createDeduper(0, () => 0);
    assert.equal(off(click) && off(click), true);
  });
});
