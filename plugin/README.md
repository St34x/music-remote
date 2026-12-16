# Music Remote — glasses plugin

Shows what the phone's music player is playing on the Even Realities G2 and controls it from the
glasses touchpad or the R1 ring. The plugin talks only to the helper app on the same phone
(`http://127.0.0.1:28901`, API v1); the helper reads the player's media session.

Status: spike. Tested against the mock helper (`tools/mock-helper.mjs`), not yet on a phone.

## What it does

Glasses: the track text (top left), a clock (top right), and a blank full-screen container that captures
input. All playback control goes through a tap menu at the bottom, copied in behaviour from the
community "Now Playing" plugin (our own code, none of theirs). The page is created once (the call has a timeout and is retried, never given up; a foreground-enter event rebuilds it); when the set of parts changes (menu,
volume column, album cover) it is rebuilt (`rebuildPageContainer`, at most one rebuild per 400 ms), otherwise
only changed texts are sent (`textContainerUpgrade`). Every container lies inside the 576 x 288 display.

```
┌──────────┐ > Music Remote     (> playing, || paused, [] stopped)        09:05
│  album   │ <title, cut with … to fit next to the cover>
│  cover   │ <artist>
│ 144x144  │ 01:23 / 04:56
└──────────┘
 ┌──────────────────────────────────────────────┐
 │  |◁　◁◁　■　▷▷　▷|　　vol: △  ▽　　─        │   (menu after a tap; filled = chosen)
 └──────────────────────────────────────────────┘
```

Album cover (plugin 0.1.7, helper >= 0.1.6): on the track screen (with or without the menu) the
cover sits at the top left as a 144 x 144 image container at (6, 6), the largest height an SDK 0.0.16
image container allows (20..288 wide, 20..144 high), ending above the menu frame (y 155); the track
text moves right of it (container x 156, lines cut with … to the narrower width). The minimal screen
and the status texts have no cover and look as before. The plugin fetches `GET /v1/art` once per
`artId` (the phone page's reload rule), decodes it in the WebView (`<img>` + canvas), and converts
it with pure functions (`src/coverArt.ts`): grey (Rec. 601 luma, transparent = black = off),
centred square crop, area-average resize, auto levels (1 % clipped at each end), Floyd-Steinberg
dither to the display's 16 grey levels, then an 8-bit greyscale PNG whose values sit exactly on the
16 levels (0, 17, ..., 255), so the host's 4-bit conversion changes nothing. It goes out with
`updateImageRawData` only when the `artId` changes, and after each create or rebuild of a page that
has the image container (a new page starts with an empty image; the menu opening and closing are
rebuilds). No art (`artId` null, a 404, a helper older than 0.1.6, a load error): no image container
at all, the page is exactly as without the feature. While the next cover loads the previous one
stays, so a track change from art to art needs one image send and no rebuild; art to no art (or
back) is one rebuild. Settings: `glassesArt` in `src/config.ts` (on/off, side, levels, dither
`floyd-steinberg` | `ordered` | `none`, clip share, format `png` | `gray8`, send timeout). Each send
is logged with its result and duration (phone Diagnostics events and the WebView console).

When something is wrong the screen says so instead of going blank: `Install and start Music Remote Helper (Android) on this
phone` (even the plain health check fails, with or without a token), `Blocked by app` (health answers, the token call does
not), `Wrong token`
(401), `Helper error` (other HTTP status), `Open Music Remote on your phone and paste the helper token` (helper answers, no token saved yet; without a token
only the token-free `/v1/health` is contacted), `Allow notification access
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
| any screen | double tap | exit (`shutDownPageContainer`, mode 1: the system asks the user); never repeats an item |
| minimal screen (`01:23 / 04:56`, "Artist – Title" in the middle, clock) | tap | back to the full screen with the menu on play/pause |
| minimal screen | swipe up / down | show the volume column (right edge); with it open, swipe up / down = volume step; closes after 3 s |

Taps within 0.7 s of a tap, swipes within 0.25 s and double taps within 1 s of the previous one are
ignored. After 10 s without input on the track screen the glasses switch to the minimal screen by
themselves; a new track shows the full screen for 10 s. All of these values are settings in
`src/config.ts` (`menu`). The Now Playing caption settings item is not offered (no captions here).

Phone page (inside the Even app; pixel icons: 16 x 16 cell SVGs in [`design/icons/`](design/icons/),
our own drawings under Apache-2.0, inlined as paths in `src/iconPaths.ts`). Dark and light follow `prefers-color-scheme`. Three
pages on hash routes, back = header arrow or the Android back gesture:

- **Now Playing** (`#/`): connection chip (tap = Settings) and gear; album art from
  `GET /v1/art?t=<token>&a=<artId>` (helper >= 0.1.6), loaded again only when `artId` changes, a
  placeholder when `artId` is null or missing, on 404 or an image error; app name, Playing/Paused,
  title, artist · album, a pixel progress bar with pixel-digit times; previous, -10 s, play/pause,
  +10 s, next; volume down/up (hold repeats, at most 10 steps) with a meter from `vol`/`volMax`.
  Buttons show a pressed look at once, send the existing `POST /v1/command` actions (`src` =
  `phone <button>`), and the controller polls right after each command; play/pause flips its glyph
  at once and settles on the next state; `cannot-seek` turns the seek buttons off until the track
  changes. States: paused, nothing playing, helper not found / token rejected (Check now, Open
  Settings), notification access missing, first run (pairing steps). No polling of its own: it
  renders on every controller render (the 1 s poll and tick).
- **Settings** (`#/settings`): connection status (incl. token rejected = 401), the pairing token
  masked as 20 bullets (Show reveals it for 10 s, Paste reads the clipboard when the WebView offers
  it, Save only for a new 32-hex token), Download helper (tries the system browser, then offers
  "Copy download link"), Diagnostics, version. The token is stored with the SDK's
  `setLocalStorage`, mirrored to the WebView's `window.localStorage` (either one restores it).
- **Diagnostics** (`#/diagnostics`): Run checks, Copy report, the report with a summary row, and
  the last 50 events, newest last.

Diagnostics report: plain, copyable text with the page `href`/`origin`, user agent, secure
context, plugin and SDK version (the SDK does not expose the Even app version; the user agent may
carry it), app bridge and glasses model, whether a token is saved (never the token), and the
`prefers-color-scheme` the WebView reports. "Run checks" runs three requests one after
another and prints for each the HTTP status (health bodies too) or the error name and message,
with the elapsed ms, then a short reading of the results. The token is never printed (`t=<hidden>`). All checks
go to the one whitelisted origin: the store build must not contain any other URL (0.1.1 also probed
`localhost:28901` and `127.0.0.1:8766` to test whitelist enforcement; those probes are gone).

| check | request | shows |
|---|---|---|
| (a) | `GET http://127.0.0.1:28901/v1/health`, no headers | helper running and reachable by a simple request |
| (b) | `GET /v1/state` with `X-Bridge-Token` (preflighted) | whether the app lets a preflight through |
| (c) | `GET /v1/state?t=<hidden>`, no headers | the plugin's own transport |

Store review: `npm run build` ends with `scripts/check-dist.mjs`, which fails when the built
`dist/` holds any `http(s)://` or `ws(s)://` string outside the `app.json` network whitelist
(reviewers scan the bundle for them). `test/store.test.ts` checks the manifest rules and scans
`src/` (and `dist/` when built) the same way. Since 0.1.5 one exact address is allowed besides the
whitelist: the helper APK link `https://st34x.github.io/music-remote/helper/music-remote-helper.apk`
(`LINKS` in the script, `phone.helperApkUrl` in `src/config.ts`). The plugin never fetches it; the
Settings row only hands it to the system browser or copies it. Any other address on that host
still fails the build. Reviewers will see this URL in the bundle; the listing names the same page.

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
| `src/glassesPage.ts` | create / rebuild / text updates of the glasses page, album cover sends |
| `src/glassesArt.ts` | glasses album cover: follows `artId`, loads and converts once per id (no DOM) |
| `src/coverArt.ts` | cover conversion: grey, crop, resize, auto levels, dither (pure) |
| `src/png.ts` | 8-bit greyscale PNG writer (pure) |
| `src/artFetch.ts` | fetch the helper's art and decode it to RGBA (WebView `<img>` + canvas) |
| `src/tokenStore.ts` | token persistence: SDK storage plus `window.localStorage` mirror |
| `scripts/check-dist.mjs` | fails the build on any URL outside the app.json whitelist (one exact browser link allowed) |
| `src/phonePage.ts` | phone page shell: routes, shared state from the controller, glue |
| `src/nowPlaying.ts` | Now Playing page DOM: art, texts, progress, controls, volume |
| `src/settingsPage.ts` | Settings page DOM: connection, token (masked), download, version |
| `src/diagPage.ts` | Diagnostics page DOM: Run checks, Copy report, report, events |
| `src/phoneView.ts` | phone page model: state, chip, card, texts per link/state (pure) |
| `src/phoneLogic.ts` | control -> command, art reload rule, token form state (pure) |
| `src/pixel.ts` | pixel icons, digits, progress cells, volume meter as crisp SVG (pure) |
| `src/iconPaths.ts` | icon paths generated from `design/icons/*.svg` (test keeps them equal) |
| `src/dom.ts` | small DOM helpers (icons, copy, pressed look) |
| `src/phone.css` | phone page styles: design tokens, dark + light |
| `src/diagnostics.ts` | diagnostics checks and report text (pure) |
| `src/version.ts` | plugin and SDK version shown in diagnostics and Settings |
| `src/config.ts` | settings (intervals, limits, exit mode, phone page timings, helper download link) |
| `../tools/mock-helper.mjs` | fake helper for tests and desktop runs (core: `mock-helper-core.mjs`) |
| `../tools/render-phone-harness.mjs` | one-file page (dist + in-page mock helper) for screenshots in a browser that cannot reach loopback |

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
advances the position while playing, and implements health, state (with `since` / 304, `vol`,
`volMax`, `artId`), album art (`GET /v1/art`: a generated PNG for tracks 1 and 2, `404 no-art`
for track 3), command, the token check (401; header or simple mode) and CORS.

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
