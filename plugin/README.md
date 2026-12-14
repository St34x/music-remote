# Music Remote — glasses plugin

Shows what the phone's music player is playing on the Even Realities G2 and controls it from the
glasses touchpad or the R1 ring. The plugin talks only to the helper app on the same phone
(`http://127.0.0.1:28901`, API v1); the helper reads the player's media session.

Status: spike. Tested against the mock helper (`tools/mock-helper.mjs`), not yet on a phone.

## What it does

Glasses: the track text (top left), a clock (top right), and an off-screen container that captures
input. All playback control goes through a tap menu at the bottom, copied in behaviour from the
community "Now Playing" plugin (our own code, none of theirs). The page is created once; when the set of parts changes (menu,
volume column) it is rebuilt (`rebuildPageContainer`, at most one rebuild per 400 ms), otherwise
only changed texts are sent (`textContainerUpgrade`).

```
> Music            (> playing, || paused, [] stopped)                 09:05
<title, cut with ... to fit one line>
<artist>
01:23 / 04:56
 ┌──────────────────────────────────────────────┐
 │  |◁　◁◁　■　▷▷　▷|　　vol: △  ▽　　─        │   (menu after a tap; filled = chosen)
 └──────────────────────────────────────────────┘
```

When something is wrong the screen says so instead of going blank: `Start Music Remote Helper on your
phone` (even the plain health check fails), `Blocked by app` (health answers, the token call does
not), `Wrong token`
(401), `Helper error` (other HTTP status), `Pair: enter token on phone`, `Allow notification access
in helper`, `Nothing playing` (and `Connecting to helper` before the first answer).

Transport: simple mode only (`../docs/protocol.md`, "Simple mode"): the token goes as `?t=` on GETs
and as `t` in a `text/plain` JSON body on `POST /v1/command`; no custom headers, so the WebView
sends no CORS preflight.

Input (glasses temples and ring alike; the source is logged and sent to the helper as `src`).
There are no direct playback gestures: a tap first shows the menu.

| Where | Gesture | Action |
|---|---|---|
| track screen, menu hidden | tap | show the menu, play/pause chosen; it hides after 5 s without input |
| menu shown | swipe down / up | choose the next / previous item (stops at the ends) |
| menu shown | tap | run the chosen item: previous track, seek -10 s, play/pause, seek +10 s, next track, volume up, volume down, minimize |
| menu shown longer than 0.6 s | double tap | run the chosen item again (twice, or once more right after a tap; seek: one jump of 2x) |
| otherwise | double tap | exit (`shutDownPageContainer`, mode 1: the system asks the user) |
| minimal screen (`01:23 / 04:56`, "Artist – Title" in the middle, clock) | tap | show the volume column (right edge); swipe up / down = volume step; closes after 3 s |
| minimal screen | double tap | back to the full screen with the menu |

Taps within 0.7 s of a tap, swipes within 0.25 s and double taps within 1 s of the previous one are
ignored. After 10 s without input on the track screen the glasses switch to the minimal screen by
themselves; a new track shows the full screen for 10 s. All of these values are settings in
`src/config.ts` (`menu`). The Now Playing caption settings item is not offered (no captions here).

Phone page (inside the Even app): helper token field + Save (stored with the SDK's
`setLocalStorage`, mirrored to the WebView's `window.localStorage`; either one is enough to restore
it), connection status, a diagnostics panel, and
the last 20 input events with their source.

Diagnostics panel: plain, copyable text (Copy button) with the page `href`/`origin`, user agent,
secure context, plugin and SDK version (the SDK does not expose the Even app version; the user
agent may carry it), app bridge and glasses model. "Run checks" runs three requests one after
another and prints for each the HTTP status (health bodies too) or the error name and message,
with the elapsed ms, then a short reading of the results. The token is never printed. All checks
go to the one whitelisted origin: the store build must not contain any other URL (0.1.1 also probed
`localhost:28901` and `127.0.0.1:8766` to test whitelist enforcement; those probes are gone).

| check | request | shows |
|---|---|---|
| (a) | `GET http://127.0.0.1:28901/v1/health`, no headers | helper running and reachable by a simple request |
| (b) | `GET /v1/state` with `X-Bridge-Token` (preflighted) | whether the app lets a preflight through |
| (c) | `GET /v1/state?t=<token>`, no headers | the plugin's own transport |

Store review: `npm run build` ends with `scripts/check-dist.mjs`, which fails when the built
`dist/` holds any `http(s)://` or `ws(s)://` string outside the `app.json` network whitelist
(reviewers scan the bundle for them). `test/store.test.ts` checks the manifest rules and scans
`src/` (and `dist/` when built) the same way.

Polling: `GET /v1/state?since=<rev>` every 1 s (304 = unchanged), every 5 s while the helper is
unreachable or rejects the token, once more right after each command. Between polls the progress
counts up locally once a second. All intervals and limits are in `src/config.ts`.

## Layout

| Path | Role |
|---|---|
| `app.json` | Even Hub manifest (package id, network whitelist) |
| `index.html` | phone page markup; loads `src/main.ts` |
| `src/main.ts` | wires SDK bridge, glasses page, controller, tap menu, phone page |
| `src/bridgeClient.ts` | HTTP client for the helper API (simple mode) |
| `src/controller.ts` | polling, backoff, local progress, which screen to show |
| `src/layout.ts` | glasses text: lines, truncation, byte budget |
| `src/gestures.ts` | SDK event -> gesture + source |
| `src/events.ts` | gesture -> tap menu; `shutDownPageContainer(1)` request |
| `src/ui.ts` | tap menu, minimal screen and volume column: the gesture state machine |
| `src/menu.ts` | menu line, glyphs, volume column, clock and minimal texts (pure) |
| `src/compact.ts` | minimal screen middle line "Artist – Title": text width estimate, cut with …, geometry (pure) |
| `src/pageLayout.ts` | glasses containers and positions per screen (pure) |
| `src/glassesPage.ts` | create / rebuild / text updates of the glasses page |
| `src/tokenStore.ts` | token persistence: SDK storage plus `window.localStorage` mirror |
| `scripts/check-dist.mjs` | fails the build on any URL outside the app.json whitelist |
| `src/phonePage.ts` | token form, status, event log |
| `src/diagnostics.ts` | diagnostics checks and report text (pure) |
| `src/diagPanel.ts` | diagnostics panel DOM: Run checks, Copy |
| `src/version.ts` | plugin and SDK version shown in diagnostics |
| `src/config.ts` | settings (intervals, limits, exit mode) |
| `../tools/mock-helper.mjs` | fake helper for tests and desktop runs |

## Build, test, pack

Node 20.19+ or 22.12+ (Vite 8 floor). Exact versions are pinned in `package.json` and
`package-lock.json`.

```sh
cd plugin
npm ci                 # install the pinned versions
npm test               # node:test, no extra runner
npm run build          # tsc type check + vite build -> dist/
npm run pack           # evenhub pack app.json dist --sdk-ver 0.0.16 -o music-remote.ehpk
```

Mock helper (no phone needed):

```sh
node tools/mock-helper.mjs --token devtoken            # from the repo root, 127.0.0.1:28901
MOCK_HELPER_TOKEN=devtoken node tools/mock-helper.mjs --mode no-access   # or --mode none
```

`--port`, `--host` and `--mode normal|none|no-access` are optional. It serves three fake tracks,
advances the position while playing, and implements health, state (with `since` / 304), command,
the token check (401; header or simple mode) and CORS.

Simulator: `@evenrealities/evenhub-simulator` 0.9.5 is a desktop app (WebKitGTK on Linux) with an
automation API (`--automation-port`). It needs `libwebkit2gtk-4.1` and a display, so it does not
run on a headless build host. On a desktop: `npx vite --host` in one shell, the mock helper in a
second, then `node node_modules/@evenrealities/evenhub-simulator/bin/index.js http://127.0.0.1:5173`.

## Installing on the phone

Install the helper app first (`../helper/README.md`), then pick one of the two paths below.

### A. Hosted page via Prototype mode (phone only, recommended)

The built plugin (`dist/`) is published with GitHub Pages at
**`https://st34x.github.io/music-remote/`**. The Even app's Prototype mode opens a plugin page by
URL or QR code, the same way the community "Now Playing" plugin is installed.

1. In the Even app on the phone, open Prototype mode.
2. Scan a QR code of `https://st34x.github.io/music-remote/` (any QR generator, or
   `npx evenhub qr --url https://st34x.github.io/music-remote/` on a computer), or enter that URL.
3. Pair with the helper (see Pairing below).

Notes:
- The page is served over https from GitHub; it talks only to `http://127.0.0.1:28901` on the
  same phone. The helper answers the browser's private-network preflight
  (`Access-Control-Allow-Private-Network: true`), so an https page may call the loopback helper.
- Vite builds with `base: './'`, so the same `dist/` works under the `/music-remote/` sub-path and
  inside an `.ehpk`.
- A hosted page updates when the Pages site is redeployed; there is no version pinning on the phone.
- Where Prototype mode sits in the Even app menus depends on the Even app version.

### B. Beta build (.ehpk; a computer once for the upload, then only the phone)

The installed CLI documentation (`@evenrealities/evenhub-cli` 0.2.0 README) describes this path.
Whether a packaged build may reach `http://127.0.0.1` (the `app.json` whitelist) is not yet tested
on a phone.

1. Have a developer account on the Even Hub portal (`https://hub.evenrealities.com`) and log in
   once on a computer: `npx evenhub login` (interactive password prompt).
2. Upload the package as a new app: `npx evenhub create music-remote.ehpk --name "Music Remote"
   --tagline "Now playing and controls"` (later versions: bump `version` in `app.json`, pack again,
   `npx evenhub upload music-remote.ehpk -m "what changed"`).
3. Put the build on the beta channel: `npx evenhub promote 0.1.1 --to beta` (the version in
   `app.json`).
4. Invite yourself as a tester: `npx evenhub testers add <your account email>`, then accept the
   invitation from the email (it expires after seven days).
5. On the phone, install the app from the beta channel in the Even app. The README says
   "Installing a beta build needs an Active membership and a build on the beta channel"; where the
   button sits in the Even app is not described in the installed docs.

The portal also handles listing edits and public review; whether the upload itself can be done
from the phone's browser is not stated in the installed docs.

Not described in the installed docs: opening an `.ehpk` file directly on the phone.

### For development: dev server QR (a computer on the same Wi-Fi as the phone)

1. On the computer, in `plugin/`: start the dev server `npx vite --host` (port 5173; no build
   needed).
2. Show the QR: `npx evenhub qr --url http://<computer-LAN-IP>:5173` (or `npx evenhub qr` to
   auto-detect the IP).
3. In the Even app's Prototype mode, scan the QR. The page is loaded from the computer, so the
   computer must stay on and on the same network while the plugin runs.

## Pairing

1. Install and start the helper app; it shows a token.
2. Open Music Remote in the Even app on the phone, type the token, tap Save.
3. The glasses show the track within a second or two; the status line on the phone page says
   `Connected to helper`.
