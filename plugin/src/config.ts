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
  /** Storage key for the pairing token (SDK storage, mirrored to window.localStorage). */
  tokenStorageKey: string;
  /** Tap menu timings and modes (parity with the community Now Playing plugin). */
  menu: MenuSettings;
  /** Phone page (Now Playing, Settings, Diagnostics). */
  phone: PhoneSettings;
  /** Album cover on the glasses track screen. */
  glassesArt: GlassesArtSettings;
};

export type GlassesArtSettings = {
  /** false = never load or show the cover on the glasses (the phone page still shows it). */
  enabled: boolean;
  /** Side of the square cover (px). SDK 0.0.16 image containers: 20..288 wide, 20..144 high. */
  side: number;
  /** Grey levels of the display (G2: 16, 4-bit greyscale). */
  levels: number;
  dither: 'floyd-steinberg' | 'ordered' | 'none';
  /** Share of the darkest and of the brightest pixels clipped by the auto levels. */
  clip: number;
  /** Bytes sent with updateImageRawData: a greyscale PNG file, or raw 8-bit grey (side x side). */
  format: 'png' | 'gray8';
  /** An image send that does not answer within this is given up (ms). */
  imageTimeoutMs: number;
};

export type PhoneSettings = {
  /** Seek step of the -10 s / +10 s buttons (s). */
  seekStepSec: number;
  /** Pressed look of a control after a tap (ms). */
  pressFlashMs: number;
  /** "Can't seek in this app" stays in the meta row this long (ms). */
  seekNoticeMs: number;
  /** Holding a volume button repeats the step this often (ms), at most holdMaxSteps steps per hold. */
  volumeHoldRepeatMs: number;
  volumeHoldMaxSteps: number;
  /** "Show" reveals the token this long (ms). */
  showTokenMs: number;
  /** "Copied" / "Link copied" feedback (ms). */
  copiedMs: number;
  /** Frame time of the playing indicator (ms). */
  eqFrameMs: number;
  /** Download address of the helper APK (opened in the system browser). */
  helperApkUrl: string;
};

export type MenuSettings = {
  /** The menu hides this long after the last menu input (ms). */
  autoHideMs: number;
  /** Taps inside this window after a tap are ignored (ms). */
  tapLockMs: number;
  /** Swipes closer together than this are ignored (ms). */
  swipeThrottleMs: number;
  /** A double tap within this time of the previous one is ignored (ms). */
  doubleTapLockMs: number;
  /** The chosen item is drawn hollow this long after a tap (ms). */
  pressFlashMs: number;
  /** Redraw this long after a tap, to end the flash (ms). */
  pressRedrawMs: number;
  /** Go to the minimal screen after autoMinimalIdleMs without input on the track screen. */
  autoMinimal: boolean;
  autoMinimalIdleMs: number;
  /** Volume column closes after this long without input (ms). */
  volumeIdleMs: number;
  /** Second state poll after a volume step (ms). */
  volumeRepollMs: number;
  /** In minimal mode a new track shows the full screen this long (ms). */
  trackPeekMs: number;
  /** "Nothing playing" shorter than this keeps the menu/minimal state (ms). */
  noneGraceMs: number;
  /** Seek step of the seek items (s); a double tap repeat moves twice as far. */
  seekStepSec: number;
  /** Minimum time between two page rebuilds (ms). */
  rebuildSpacingMs: number;
  /** A page rebuild / text update that does not answer within this is given up (ms). */
  rebuildTimeoutMs: number;
  textTimeoutMs: number;
  /** Rows of the volume column. */
  volumeRows: number;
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
  eventLogSize: 50,
  tokenStorageKey: 'bridgeToken',
  menu: {
    autoHideMs: 5000,
    tapLockMs: 700,
    swipeThrottleMs: 250,
    doubleTapLockMs: 1000,
    pressFlashMs: 220,
    pressRedrawMs: 240,
    autoMinimal: true,
    autoMinimalIdleMs: 10000,
    volumeIdleMs: 3000,
    volumeRepollMs: 200,
    trackPeekMs: 10000,
    noneGraceMs: 5000,
    seekStepSec: 10,
    rebuildSpacingMs: 400,
    rebuildTimeoutMs: 4000,
    textTimeoutMs: 3000,
    volumeRows: 9,
  },
  phone: {
    seekStepSec: 10,
    pressFlashMs: 100,
    seekNoticeMs: 3000,
    volumeHoldRepeatMs: 300,
    volumeHoldMaxSteps: 10,
    showTokenMs: 10000,
    copiedMs: 2000,
    eqFrameMs: 400,
    helperApkUrl: 'https://st34x.github.io/music-remote/helper/music-remote-helper.apk',
  },
  glassesArt: {
    enabled: true,
    side: 144,
    levels: 16,
    dither: 'floyd-steinberg',
    clip: 0.01,
    format: 'png',
    imageTimeoutMs: 5000,
  },
};
