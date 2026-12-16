# Bridge protocol v1

HTTP/JSON between the glasses plugin (a WebView inside the Even app) and the Music Remote Helper app on the same phone.

- Base URL: `http://127.0.0.1:28901` (loopback only, the helper never listens on another address; port is a constant in the helper, `Config.PORT`).
- All bodies are UTF-8 JSON (the one exception is the image of `GET /v1/art`, helper >= 0.1.6). Responses use `Content-Type: application/json; charset=utf-8`; request bodies may be sent as `application/json` or, in simple mode, `text/plain`. Every response carries `Cache-Control: no-store`.
- The wire contract is implemented as one pure function (`ApiHandler`) and covered by JVM unit tests plus a real-socket test.

## Auth

- The helper creates a random 128-bit token on first start (32 lowercase hex characters) and shows it in its UI. "New token" replaces it at once; the old one stops working immediately.
- Every endpoint except `GET /v1/health` and `OPTIONS` needs the token, sent in one of two ways: the header `X-Bridge-Token: <token>`, or simple mode (next section). Missing or wrong token: `401 {"ok":false,"error":"unauthorized"}` (the check runs before routing, so unknown paths also give 401 without a token). The header name is case-insensitive; the value is compared in constant time.
- The plugin stores the token once (for example with `bridge.setLocalStorage`) and sends it on every call. The plugin uses simple mode only (since plugin 0.1.1); the header form stays for other clients and for the plugin's diagnostics check (b).

## Simple mode (no preflight)

A custom header such as `X-Bridge-Token` makes the WebView send a CORS preflight (`OPTIONS`) first, and the Even app may block that. Simple mode carries the token in places that keep the request a CORS "simple request", so no preflight is sent at all. It is the same kind of request (plain GET, no custom headers) the community "Now Playing" plugin uses to reach its loopback helper on the operator's phone.

- `GET` with the token as query parameter `t`: `GET /v1/state?t=<token>`, `GET /v1/state?since=<rev>&t=<token>` and (helper >= 0.1.6) `GET /v1/art?t=<token>`.
- `POST /v1/command` with `Content-Type: text/plain` and the JSON body `{"cmd":"next","t":"<token>"}`: field `t` of the JSON body. `text/plain` is a CORS-safelisted type, so this POST is not preflighted either; the body is still JSON. The helper does not look at the request `Content-Type`, so `application/json` with the same body works too (but is preflighted).
- No other headers are sent.

Helper rules (since helper 0.1.1; the header still works):

- The helper takes every credential the request presents: the `X-Bridge-Token` header, the query parameter `t` (on any method), and on `POST` the field `t` of the JSON body. Each is compared in constant time; any one matching is enough. Wrong or missing everywhere: `401`, the same as for the header.
- The 4096-character body limit applies: a token inside an oversized body is not honoured.
- Responses and CORS headers are the same as for header calls. The token is never logged or echoed.
- A URL with `?t=` can end up in logs of whoever sees the URL; the helper and the plugin never log it (the plugin's diagnostics print `?t=<hidden>` literally, never the value; the phone page's album-art `<img>` URL carries `?t=` too and is never logged or shown). Other clients that can send the header may prefer it.
- Ship both sides together: a helper older than 0.1.1 answers simple-mode calls with `401`, which the plugin shows as `Wrong token`.

Plugin behaviour (since plugin 0.1.1): every authenticated call uses simple mode. When a call fails at the network level (fetch throws: no HTTP answer), the plugin sends the plain `GET /v1/health` to tell the cases apart and shows on the glasses:

| result | glasses text |
|---|---|
| `GET /v1/health` fails too | `Install and start Music Remote Helper (Android) on this phone` (plugin 0.1.6; `Start Music Remote Helper on your phone` in 0.1.2 to 0.1.5) |
| no token saved yet, `GET /v1/health` answers (plugin 0.1.6: the only call made without a token) | `Open Music Remote on your phone and paste the helper token` |
| no token saved yet, `GET /v1/health` fails | `Install and start Music Remote Helper (Android) on this phone` |
| health answers, the token call fails at the network level | `Blocked by app` |
| `401` | `Wrong token` |
| another unexpected HTTP status | `Helper error` |

## CORS

Every response, including errors, 204 and 304, carries:

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Headers: X-Bridge-Token, Content-Type
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Private-Network: true
Access-Control-Max-Age: 600
```

`OPTIONS <any path>` returns `204` with no body and needs no token (CORS preflight). Because the header token is a custom header, a browser always preflights a header call; simple-mode calls are not preflighted.

`Access-Control-Allow-Private-Network: true` answers Chromium's private-network preflight, which a public https page (for example the plugin hosted on GitHub Pages) triggers when it calls a loopback address. It grants nothing beyond CORS: every call except health still needs the token.

## Endpoints

### `GET /v1/health` (no token)

`200 {"ok":true,"v":1}`. Use it to tell "helper not running" from "token wrong".

### `GET /v1/state`

`200` with:

```json
{"rev":1792400000,"playing":true,"state":"playing","pkg":"com.google.android.apps.youtube.music","title":"Song","artist":"Artist","album":"Album","pos":83000,"dur":215000,"vol":7,"volMax":15,"artId":"3fa9c2d41b07"}
```

| field | type | meaning |
|---|---|---|
| `rev` | number | Opaque change counter. Compare for equality only (it starts at the epoch second on every helper start, so a restart never reuses an old value). Moves when the followed session, its state, title, artist, album, duration, or its position record changes (seek, pause, resume). It does not move while a track simply plays on. |
| `playing` | bool | `state == "playing"` |
| `state` | string | `playing`, `paused`, `stopped`, `none` (no media session), `no-access` (notification access not granted). Buffering, connecting and skipping count as `playing`; error counts as `stopped`. |
| `pkg` | string | Package of the followed media app; `""` if none |
| `title`, `artist`, `album` | string | `""` when unknown |
| `pos` | number (ms) | Playback position, extrapolated to the moment of the response while playing (clamped to `dur` when `dur > 0`); 0 if unknown |
| `dur` | number (ms) | Track duration; 0 if unknown |
| `vol`, `volMax` | number | Volume step and scale of what `volup`/`voldown` move (helper >= 0.1.4): the followed session's own volume when it reports one (`MediaController.getPlaybackInfo`, e.g. a cast device), else the music stream (`AudioManager.STREAM_MUSIC`). The scale is device dependent (15, 25, 30 ...). `0`/`0` = unknown (no-access, or an older helper: the plugin then offers no volume column). A change moves `rev`. |
| `artId` | string or null | Helper >= 0.1.6. Short opaque id (12 hex characters, a hash of the image bytes) of the followed track's album art, `null` when there is none (or no session, or no access, or a helper that has not found any art yet). Compare for equality only: when it differs from the last one, reload `GET /v1/art`; when it is `null`, show no picture. Art that arrives after the text (same title, new image) changes `artId` and so `rev`. An older helper sends no `artId` field: treat a missing field as `null`. |

`no-access` and `none` keep the full shape with empty strings and zeros, for example `{"rev":1792400001,"playing":false,"state":"no-access","pkg":"","title":"","artist":"","album":"","pos":0,"dur":0,"vol":0,"volMax":0,"artId":null}`. `none` still reports the music stream volume.

Session choice: the controller whose package is the preferred player (`com.google.android.apps.youtube.music`, constant `Config.PREFERRED_PLAYER_PACKAGE`), else the first session that is playing, else the first session.

#### Cheap polling: `?since=<rev>`

`GET /v1/state?since=1792400000`: if the current `rev` equals `since`, the answer is `304` with an empty body (no JSON to parse). Anything else (different rev, missing, not a number) gives `200` with the full state. Since `pos` is extrapolated per response and `rev` does not move during plain playback, a client that wants a progress bar should keep the last `pos` and the time it arrived and extrapolate locally while `playing`, and re-sync from any `200`.

### `GET /v1/art` (helper >= 0.1.6)

The album art of the followed track, for an `<img src>` in the plugin's phone page and (plugin >= 0.1.7) a `fetch` by the plugin, which turns it into the greyscale cover on the glasses: `GET /v1/art?t=<token>` (same token rule as `/v1/state`: header, or the query parameter `t`, which is what an `<img>` can send; extra query parameters such as `&a=<artId>` are ignored, so the plugin may add the `artId` to bust its own image cache). Same CORS and `Cache-Control: no-store` headers as every other response.

- `200` with `Content-Type: image/jpeg` (or `image/png` when the picture really has transparency) and the image as the body. At most 512 px on the long side and never more than 512 KB (524288 bytes); the helper downsizes (JPEG quality 85 first, then smaller steps) and answers `404` instead if nothing fits.
- `404 {"ok":false,"error":"no-art"}` when the followed track has no art (no session, no access, or the player offers none).
- `401` without a valid token (the check runs first, as everywhere); `405` for other methods than `GET` (and `OPTIONS`).

Source: the followed media session's own `MediaMetadata` bitmaps in this order: `METADATA_KEY_ALBUM_ART`, `METADATA_KEY_ART`, `METADATA_KEY_DISPLAY_ICON`. Only if none is present, a `content://` URI of the matching `*_URI` keys is opened through `ContentResolver` when that works without any extra permission (otherwise skipped). `http(s)://` and `file://` URIs are never fetched: the helper does not go to the internet. The image is kept in memory for the current track only, recomputed when the track or its art source changes (the source key, or for a bitmap its size; a player that replaces the picture with a same-size one while title, artist, album and duration stay the same is not noticed), and never written to disk. The image served always belongs to the `artId` of the latest `/v1/state`, unless the track changed in between: read `/v1/state` again when in doubt.

### `POST /v1/command`

Body: `{"cmd":"play"}` where `cmd` is one of `play`, `pause`, `toggle`, `next`, `prev`, `volup`, `voldown` (helper >= 0.1.4), or `seek` with `by` (below) (exact, lower case). Extra keys are ignored (except `t`, the simple-mode token, and `src`). Header clients send `Content-Type: application/json`; simple mode sends `Content-Type: text/plain` with the same JSON plus `t`.

- `200 {"ok":true}` command sent to the followed session.
- `200 {"ok":false,"error":"no-session"}` valid command but nothing to send it to (no session, or no notification access).
- `200 {"ok":false,"error":"cannot-seek"}` `seek` to a player that does not accept seeks (no `PlaybackState.ACTION_SEEK_TO`, e.g. live streams) or reports no position.
- `400 {"ok":false,"error":"unknown-cmd"}` unknown command, malformed JSON or empty body.
- `400 {"ok":false,"error":"bad-arg"}` `seek` without a finite number `by`.
- `413 {"ok":false,"error":"too-large"}` body over 4096 characters.

`toggle` pauses when the session is playing, otherwise plays. Helper >= 0.1.8 sends `play` / `pause` (and `toggle` after that choice) like a headset button, as a `KEYCODE_MEDIA_PLAY` / `KEYCODE_MEDIA_PAUSE` press: through `AudioManager.dispatchMediaKeyEvent` (the call Android's Bluetooth AVRCP target makes) when the system's media-key session is the followed one, else with `MediaController.dispatchMediaButtonEvent` to the followed session, and only if that is refused with `TransportControls.play()` / `pause()`; `next` / `prev` use `TransportControls.skipToNext()` / `skipToPrevious()`. `volup` / `voldown` move the followed session's volume one step (`MediaController.adjustVolume(ADJUST_RAISE / ADJUST_LOWER, 0)`: no system volume panel; for a local player that is the music stream, for a cast session the remote device). `seek`: `{"cmd":"seek","by":-10000}` moves playback by `by` milliseconds (signed, rounded to whole ms) from where it is now, clamped to `[0, dur]` (clamped only at 0 when dur is unknown; `TransportControls.seekTo`); a second seek within 4 s counts from the first one's target, because players report the new position late. Commands are fire-and-forget: poll `/v1/state` to see the effect.

Optional `src` (helper >= 0.1.3, plugin >= 0.1.3): a short text naming the input that caused the command, e.g. `{"cmd":"toggle","src":"menu playpause <- click/ring sys:0","t":"..."}`. It changes nothing in the answer; the helper writes every command (time, `cmd`, `src` or the `Origin` header, what was sent to which player, and the result; for `seek` the milliseconds and the outcome) plus every play-state change of the followed session to the activity list on its Diagnostics page (helper 0.1.7; on the main screen before) (last 20, newest first). Refused command calls (wrong token, unknown command, bad seek) are listed too (a wrong-token line carries no `src`); the token never is. Helper 0.1.4 also lists audio routing changes there, in their own 20-line buffer (helper 0.1.7: their own "Audio route" card) (audio mode, communication device, Bluetooth SCO, Bluetooth/LE outputs, output devices added or removed with the present ones at start as one line, music stream volume and mute, active players with usage and output device); it only reads them.

Plugin (0.1.3) use: every command comes from the tap menu (`prev`, `seek` by -10 s, `toggle`, `seek` by +10 s, `next`, `volup`, `voldown`) or, on the minimal screen, from the volume column (`volup` / `voldown`); see `plugin/README.md`.

## Other status codes

| code | when |
|---|---|
| 401 | token missing or wrong |
| 404 | unknown path (after the token check) `{"ok":false,"error":"not-found"}`; `GET /v1/art` without art `{"ok":false,"error":"no-art"}` |
| 405 | wrong method for a known path, `Allow` header set `{"ok":false,"error":"method-not-allowed"}` |
| 500 | internal error `{"ok":false,"error":"internal"}` |

## Not in v1

`like`, `canSeek`/`canLike` fields, absolute seek, WebSocket push. They are planned for later versions; `v` in `/v1/health` and the `/v1/` prefix are the extension points.
