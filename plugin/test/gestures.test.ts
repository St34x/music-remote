import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evenHubEventFromJson } from '@evenrealities/even_hub_sdk';
import { createDeduper, readInput } from '../src/gestures.ts';

// Events are built with the SDK's own parser from host-style JSON, as the bridge delivers them.
const ev = (type: string, jsonData: Record<string, unknown>) => evenHubEventFromJson({ type, jsonData });

describe('gesture -> command map', () => {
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
    assert.equal(readInput(ev('listEvent', {}))?.gesture, 'click');
  });

  // Regression (operator: sound stopped by itself after a while): the SDK parser leaves eventType
  // undefined for values it does not know, and the old code read every one of those as a click -> toggle.
  it('a sys event the SDK cannot type, or with no type and no source, is never a click', () => {
    const notClicks: Record<string, unknown>[] = [
      {},
      { systemExitReasonCode: 3 },
      { eventType: 11 },
      { eventType: 99, eventSource: 2 },
      { eventType: 'SCREEN_OFF' },
      { eventType: '5' },
      { Event_Type: 'SOMETHING_NEW', eventSource: 1 },
      { event_type: 42 },
    ];
    for (const jsonData of notClicks) {
      const input = readInput(ev('sysEvent', jsonData));
      assert.notEqual(input?.gesture, 'click', JSON.stringify(jsonData));
      assert.equal(input?.gesture ?? 'other', 'other', JSON.stringify(jsonData));
    }
    assert.equal(readInput(ev('sysEvent', { eventType: 77 }))?.raw, 'sys:unknown-type');
    assert.equal(readInput(ev('sysEvent', {}))?.raw, 'sys:no-type-no-source');
  });

  it('a text or list event with an unknown type is not a click either', () => {
    assert.equal(readInput(ev('textEvent', { containerID: 1, eventType: 'WHATEVER' }))?.gesture, 'other');
    assert.equal(readInput(ev('listEvent', { eventType: 50 }))?.gesture, 'other');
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
