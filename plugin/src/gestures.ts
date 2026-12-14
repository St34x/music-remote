// Glasses/ring input -> action. Pure: takes the SDK's parsed event, returns what to do.
import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk';
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk';
import type { Command } from './bridgeClient.ts';

export type Gesture = 'click' | 'double-click' | 'swipe-up' | 'swipe-down' | 'long-press' | 'other';
export type Source = 'glasses-right' | 'glasses-left' | 'ring' | 'unknown';
export type Input = { gesture: Gesture; source: Source; raw: string };
export type Action = { kind: 'command'; cmd: Command } | { kind: 'exit' } | { kind: 'none' };

const GESTURES: ReadonlyMap<OsEventTypeList, Gesture> = new Map([
  [OsEventTypeList.CLICK_EVENT, 'click'],
  [OsEventTypeList.DOUBLE_CLICK_EVENT, 'double-click'],
  [OsEventTypeList.SCROLL_TOP_EVENT, 'swipe-up'],
  [OsEventTypeList.SCROLL_BOTTOM_EVENT, 'swipe-down'],
  [OsEventTypeList.LONG_PRESS_EVENT, 'long-press'],
]);

const SOURCES: ReadonlyMap<EventSourceType, Source> = new Map([
  [EventSourceType.TOUCH_EVENT_FROM_GLASSES_R, 'glasses-right'],
  [EventSourceType.TOUCH_EVENT_FROM_GLASSES_L, 'glasses-left'],
  [EventSourceType.TOUCH_EVENT_FROM_RING, 'ring'],
]);

/** Input-carrying event types; lifecycle/IMU sys events are not user gestures. */
const NON_INPUT: ReadonlySet<OsEventTypeList> = new Set([
  OsEventTypeList.FOREGROUND_ENTER_EVENT,
  OsEventTypeList.FOREGROUND_EXIT_EVENT,
  OsEventTypeList.ABNORMAL_EXIT_EVENT,
  OsEventTypeList.SYSTEM_EXIT_EVENT,
  OsEventTypeList.IMU_DATA_REPORT,
  OsEventTypeList.LONG_PRESS_RELEASE_EVENT,
]);

/**
 * Extract the gesture from an SDK event (text or sys event; glasses and ring alike).
 * CLICK_EVENT is 0, the protobuf default, so the host may omit eventType for a click:
 * an input event without eventType counts as a click (checked against the SDK parser,
 * which leaves eventType undefined when the field is absent).
 */
export function readInput(ev: EvenHubEvent): Input | null {
  const sys = ev.sysEvent;
  const text = ev.textEvent;
  const list = ev.listEvent;
  const item = sys ?? text ?? list;
  if (!item) return null;
  const type = item.eventType ?? OsEventTypeList.CLICK_EVENT;
  if (NON_INPUT.has(type)) return null;
  if (sys?.imuData) return null;
  const source = (sys?.eventSource !== undefined && SOURCES.get(sys.eventSource)) || 'unknown';
  const kind = sys ? 'sys' : text ? 'text' : 'list';
  return { gesture: GESTURES.get(type) ?? 'other', source, raw: `${kind}:${type}` };
}

export function actionFor(gesture: Gesture): Action {
  switch (gesture) {
    case 'click':
      return { kind: 'command', cmd: 'toggle' };
    case 'swipe-down':
      return { kind: 'command', cmd: 'next' };
    case 'swipe-up':
      return { kind: 'command', cmd: 'prev' };
    case 'double-click':
      return { kind: 'exit' };
    default:
      return { kind: 'none' };
  }
}

/** Drops a repeat of the same gesture+source inside windowMs (host may report one tap twice). */
export function createDeduper(windowMs: number, now: () => number = Date.now) {
  let last = { key: '', at: -Infinity };
  return (input: Input): boolean => {
    const key = `${input.gesture}/${input.source}`;
    const t = now();
    const dup = windowMs > 0 && key === last.key && t - last.at < windowMs;
    last = { key, at: t };
    return !dup;
  };
}
