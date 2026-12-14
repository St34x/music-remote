// Glasses/ring input -> gesture. Pure: takes the SDK's parsed event, returns the gesture and its
// source; what a gesture does is decided by the menu state machine (ui.ts).
import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk';
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk';

export type Gesture = 'click' | 'double-click' | 'swipe-up' | 'swipe-down' | 'long-press' | 'other';
export type Source = 'glasses-right' | 'glasses-left' | 'ring' | 'unknown';
export type Input = { gesture: Gesture; source: Source; raw: string };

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

/** True when the host payload carries the named field (any spelling: camelCase, Proto_Name, snake_case). */
function hasRawField(raw: unknown, name: string): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const want = name.toLowerCase();
  return Object.keys(raw).some((k) => k.replace(/_/g, '').toLowerCase() === want);
}

/**
 * Extract the gesture from an SDK event (text or sys event; glasses and ring alike).
 *
 * CLICK_EVENT is 0, the protobuf default, so the host may omit eventType for a click. But the SDK
 * parser ALSO leaves eventType undefined when the host sends a value it does not know (a newer event
 * number, an unknown name, a numeric string), and for a sys event that carries no type at all
 * (e.g. only systemExitReasonCode). Reading all of those as a click sent a `toggle`, i.e. a pause,
 * with nobody touching anything. So:
 * - eventType field present in the raw payload but not understood -> 'other' (no command);
 * - eventType absent: a text/list container event is a click; a sys event is a click only when it
 *   names its source (temple or ring), as the SDK documents for CLICK, otherwise 'other'.
 */
export function readInput(ev: EvenHubEvent): Input | null {
  const sys = ev.sysEvent;
  const text = ev.textEvent;
  const list = ev.listEvent;
  const item = sys ?? text ?? list;
  if (!item) return null;
  if (sys?.imuData) return null;
  const kind = sys ? 'sys' : text ? 'text' : 'list';
  const source = (sys?.eventSource !== undefined && SOURCES.get(sys.eventSource)) || 'unknown';
  if (item.eventType === undefined) {
    if (hasRawField(ev.jsonData, 'eventType')) return { gesture: 'other', source, raw: `${kind}:unknown-type` };
    if (sys && source === 'unknown') return { gesture: 'other', source, raw: 'sys:no-type-no-source' };
  }
  const type = item.eventType ?? OsEventTypeList.CLICK_EVENT;
  if (NON_INPUT.has(type)) return null;
  return { gesture: GESTURES.get(type) ?? 'other', source, raw: `${kind}:${type}` };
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
