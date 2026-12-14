# Music Remote

Control the music player on your Android phone from Even Realities G2 smart glasses and the R1
ring: see what is playing (title, artist, progress) on the glasses and play/pause, skip to the
next or previous track with a tap or swipe. The first target player is YouTube Music; other
players that publish an Android media session are followed when YouTube Music is not active.

Music Remote is an independent open-source project. It is not affiliated with, endorsed by or
sponsored by Even Realities or Google. "Even Realities", "G2", "R1" and "YouTube Music" are
trademarks of their respective owners and are named here only to describe compatibility.

**Status: early prototype, version 0.1.1** (helper and plugin). Both parts build and pass their
unit tests; testing on real glasses and phones has just started. Expect rough edges.

What 0.1.1 changed:

- **Simple requests.** The plugin no longer sends a custom header: the token travels as `?t=` on
  GET and inside a `text/plain` JSON body on POST, so the Even app's WebView sends plain requests
  with no CORS preflight. The helper accepts this form (and still the `X-Bridge-Token` header).
  Plugin and helper 0.1.1 belong together: an older helper answers the new plugin with 401.
- **Errors on screen.** When the helper cannot be reached the glasses say why: `Helper not
  running`, `Blocked by app`, `Wrong token` or `Helper error`. The plugin's phone page has a
  diagnostics panel (five loopback checks, copyable report). The helper's screen shows whether its
  server is running, starting, stopped or failed with the reason, remembers the **Bridge on**
  switch and starts again after a reboot or an update.

## How it works

```
 G2 glasses / R1 ring
        |  (Bluetooth, handled by the official Even app)
 Even app on the phone
   └─ Music Remote web plugin (page loaded in the Even app)
        |  HTTP on 127.0.0.1:28901, token as ?t= / in the body (no preflight)
 Music Remote Helper (Android app on the same phone)
        |  Android MediaSession API
 YouTube Music (or another player)
```

Two parts:

- **Helper app** (`helper/`, Kotlin, no third-party UI libraries): reads the active media session
  with Android's `MediaSessionManager` and sends play/pause/next/previous to it. It serves a small
  JSON API on `127.0.0.1:28901` only (loopback; other devices on the network cannot reach it).
  Every call except a health check needs a random pairing token that the helper generates and
  shows on its screen. Protocol: [`docs/protocol.md`](docs/protocol.md).
- **Glasses plugin** (`plugin/`, TypeScript + Vite, Even Hub SDK): a web page that runs inside the
  Even app. It polls the helper once a second, draws a four-line text screen on the glasses and
  maps glasses/ring gestures to commands. The phone side of the page has the token field, a
  connection status, a diagnostics panel and a short gesture log. Details:
  [`plugin/README.md`](plugin/README.md).

Glasses screen and gestures:

```
> Music            (> playing, || paused, [] stopped)
<title>
<artist>
01:23 / 04:56
```

| Gesture (temple touchpad or R1 ring) | Action |
|---|---|
| click | play / pause |
| swipe down | next track |
| swipe up | previous track |
| double click | leave the plugin |

## Install (user)

You need an Android phone (Android 13 or newer) with the official Even app paired to your G2
glasses.

1. **Helper app.** There is no prebuilt release yet: build the APK (see Build below) and install
   it on the phone. Then follow [`helper/README.md`](helper/README.md#install-on-the-phone):
   allow restricted settings (needed for sideloaded apps on Android 13+), grant notification
   access, set battery use to Unrestricted, switch **Bridge on** and copy the pairing token.
2. **Glasses plugin.** In the Even app open Prototype mode and scan a QR code of, or enter,
   **https://st34x.github.io/music-remote/**. The plugin page is served by GitHub Pages from
   this repository. A packaged `.ehpk` beta build is the alternative; see
   [`plugin/README.md`](plugin/README.md#installing-on-the-phone).
3. **Pair.** On the plugin's phone page paste the token and tap Save. The glasses show the current
   track within a second or two.

## Security and privacy notes

- **Notification access.** Android only lets an app see other apps' media sessions if it holds
  notification-listener access, so the helper must ask for it. The helper's listener service is
  empty: it reads no notifications; it exists only to satisfy that Android rule.
- **Loopback only.** The helper's HTTP server binds `127.0.0.1` and refuses other addresses (a
  unit test checks this). Nothing is sent off the phone; the helper makes no network requests
  of its own (Android's INTERNET permission is declared only because opening a listening socket
  needs it).
- **Pairing token.** 128 random bits, shown in the helper, required on every call except
  `/v1/health`, compared in constant time. "New token" revokes the old one at once. Any app on
  the same phone that knows the token can control playback, so do not share it. The plugin sends
  it in the URL (`?t=`) or the request body; neither side logs it.
- **CORS.** The helper answers with `Access-Control-Allow-Origin: *` and the private-network
  preflight header so the hosted https page may call it; the token is still required.
- **Hosted page.** The plugin page loaded from GitHub Pages is the code in this repository's
  `gh-pages` branch; it talks only to the helper on `127.0.0.1`. The token is stored with the
  Even app's plugin storage on the phone.
- No secrets are kept in this repository.

## Build and test

Helper (JDK 21 and the Android SDK platform 36; Gradle is fetched by the wrapper):

```sh
export ANDROID_HOME=/path/to/android-sdk
cd helper
./gradlew --no-daemon testDebugUnitTest assembleDebug
# APK: helper/app/build/outputs/apk/debug/app-debug.apk
```

Plugin (Node 20.19+ or 22.12+):

```sh
cd plugin
npm ci
npm test          # node:test unit tests
npm run build     # type check + vite build -> plugin/dist/
```

A fake helper for desktop runs without a phone: `node tools/mock-helper.mjs --token devtoken`
(see [`plugin/README.md`](plugin/README.md)).

## Credits

Music Remote was written from scratch, but the approach (a loopback media bridge on the phone
plus a web plugin in the Even app) was first shown to work by community projects. Thanks to:

- [r-tkbyc/takemotions-media-bridge](https://github.com/r-tkbyc/takemotions-media-bridge)
  (MIT): an Android media bridge on 127.0.0.1 built on `MediaSessionManager` and an empty
  notification listener. Since 0.1.1 the helper's service start path, the remembered on/off
  switch and the boot receiver follow its structure closely (written independently, no code
  copied); its MIT notice is kept in [`helper/NOTICE`](helper/NOTICE).
- [r-tkbyc/even-now-playing](https://github.com/r-tkbyc/even-now-playing): a hosted "Now Playing"
  glasses plugin opened through Prototype mode. Its plain loopback requests showed that simple
  (non-preflighted) requests get through the Even app; plugin 0.1.1 uses the same kind.
- [aramood/even-g2-media-remote](https://github.com/aramood/even-g2-media-remote): a G2 media
  remote with a versioned state/command API.

No code from these projects is included here. The built plugin bundles the Even Hub SDK (MIT);
its notice and the Media Bridge notice are in [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt),
which is also published next to the hosted plugin page.

## License

Apache License 2.0, see [`LICENSE`](LICENSE). Third-party notices:
[`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt) and [`helper/NOTICE`](helper/NOTICE).
