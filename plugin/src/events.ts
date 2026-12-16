// Glasses/ring event -> the menu state machine, and the exit request. No DOM; the ui, controller
// and bridge are injected so the paths can be tested without the app.
import { OsEventTypeList } from '@evenrealities/even_hub_sdk';
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { readInput } from './gestures.ts';
import type { Gesture } from './gestures.ts';

export type EventDeps = {
  ui: { onGesture(g: Gesture, input: string): void };
  ctl: { pollNow(): Promise<void> };
  /** The app returned to the foreground: rebuild the glasses page (it may be gone or half-built). */
  onForeground?: () => void;
  log: (text: string) => void;
};

export type ExitBridge = { shutDownPageContainer(exitMode?: number): Promise<boolean> };

/**
 * Every gesture goes to the menu state machine (ui.ts); there are no direct playback gestures:
 * all control goes through the tap menu, as in the community Now Playing plugin.
 */
export function handleEvent(deps: EventDeps, ev: EvenHubEvent): void {
  if (ev.sysEvent?.eventType === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
    deps.onForeground?.();
    void deps.ctl.pollNow();
  }
  const input = readInput(ev);
  if (!input) return;
  deps.log(`${input.gesture} from ${input.source} (${input.raw})`);
  deps.ui.onGesture(input.gesture, `${input.gesture}/${input.source} ${input.raw}`);
}

/** shutDownPageContainer(exitMode); a refusal or failure is logged, never thrown. */
export function requestExit(bridge: ExitBridge, exitMode: number, log: (text: string) => void): void {
  void bridge.shutDownPageContainer(exitMode).then(
    (ok) => {
      if (!ok) log('exit request refused by the app');
    },
    (e: unknown) => log(`exit request failed: ${String(e)}`),
  );
}
