# Bridge protocol v1

HTTP/JSON between the glasses plugin (a WebView inside the Even app) and the Music Remote Helper app on the same phone.

- Base URL: `http://127.0.0.1:28901` (loopback only, the helper never listens on another address; port is a constant in the helper, `Config.PORT`).
- All bodies are UTF-8 JSON. Responses use `Content-Type: application/json; charset=utf-8`; request bodies may be sent as `application/json` or, in simple mode, `text/plain`. Every response carries `Cache-Control: no-store`.
- The wire contract is implemented as one pure function (`ApiHandler`) and covered by JVM unit tests plus a real-socket test.

## Auth

- The helper creates a random 128-bit token on first start (32 lowercase hex characters) and shows it in its UI. "New token" replaces it at once; the old one stops working immediately.
- Every endpoint except `GET /v1/health` and `OPTIONS` needs the token, sent in one of two ways: the header `X-Bridge-Token: <token>`, or simple mode (next section). Missing or wrong token: `401 {"ok":false,"error":"unauthorized"}` (the check runs before routing, so unknown paths also give 401 without a token). The header name is case-insensitive; the value is compared in constant time.
- The plugin stores the token once (for example with `bridge.setLocalStorage`) and sends it on every call. The plugin uses simple mode only (since plugin 0.1.1); the header form stays for other clients and for the plugin's diagnostics check (b).

## Simple mode (no preflight)

A custom header such as `X-Bridge-Token` makes the WebView send a CORS preflight (`OPTIONS`) first, and the Even app may block that. Simple mode carries the token in places that keep the request a CORS "simple request", so no preflight is sent at all. It is the same kind of request (plain GET, no custom headers) the community "Now Playing" plugin uses to reach its loopback helper on the operator's phone.

- `GET` with the token as query parameter `t`: `GET /v1/state?t=<token>` and `GET /v1/state?since=<rev>&t=<token>`.
- `POST /v1/command` with `Content-Type: text/plain` and the JSON body `{"cmd":"next","t":"<token>"}`: field `t` of the JSON body. `text/plain` is a CORS-safelisted type, so this POST is not preflighted either; the body is still JSON. The helper does not look at the request `Content-Type`, so `application/json` with the same body works too (but is preflighted).
- No other headers are sent.

Helper rules (since helper 0.1.1; the header still works):

- The helper takes every credential the request presents: the `X-Bridge-Token` header, the query parameter `t` (on any method), and on `POST` the field `t` of the JSON body. Each is compared in constant time; any one matching is enough. Wrong or missing everywhere: `401`, the same as for the header.
- The 4096-character body limit applies: a token inside an oversized body is not honoured.
- Responses and CORS headers are the same as for header calls. The token is never logged or echoed.
- A URL with `?t=` can end up in logs of whoever sees the URL; the helper and the plugin never log it (the plugin's diagnostics print `?t=<token>` literally, never the value). Other clients that can send the header may prefer it.
- Ship both sides together: a helper older than 0.1.1 answers simple-mode calls with `401`, which the plugin shows as `Wrong token`.

Plugin behaviour (since plugin 0.1.1): every authenticated call uses simple mode. When a call fails at the network level (fetch throws: no HTTP answer), the plugin sends the plain `GET /v1/health` to tell the cases apart and shows on the glasses:

| result | glasses text |
|---|---|
| `GET /v1/health` fails too | `Start Music Remote Helper on your phone` (plugin 0.1.2; `Helper not running` before) |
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
{"rev":1792400000,"playing":true,"state":"playing","pkg":"com.google.android.apps.youtube.music","title":"Song","artist":"Artist","album":"Album","pos":83000,"dur":215000,"vol":7,"volMax":15}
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

`no-access` and `none` keep the full shape with empty strings and zeros, for example `{"rev":1792400001,"playing":false,"state":"no-access","pkg":"","title":"","artist":"","album":"","pos":0,"dur":0,"vol":0,"volMax":0}`. `none` still reports the music stream volume.

Session choice: the controller whose package is the preferred player (`com.google.android.apps.youtube.music`, constant `Config.PREFERRED_PLAYER_PACKAGE`), else the first session that is playing, else the first session.

#### Cheap polling: `?since=<rev>`

`GET /v1/state?since=1792400000`: if the current `rev` equals `since`, the answer is `304` with an empty body (no JSON to parse). Anything else (different rev, missing, not a number) gives `200` with the full state. Since `pos` is extrapolated per response and `rev` does not move during plain playback, a client that wants a progress bar should keep the last `pos` and the time it arrived and extrapolate locally while `playing`, and re-sync from any `200`.

### `POST /v1/command`

Body: `{"cmd":"play"}` where `cmd` is one of `play`, `pause`, `toggle`, `next`, `prev`, `volup`, `voldown` (helper >= 0.1.4), or `seek` with `by` (below) (exact, lower case). Extra keys are ignored (except `t`, the simple-mode token, and `src`). Header clients send `Content-Type: application/json`; simple mode sends `Content-Type: text/plain` with the same JSON plus `t`.

- `200 {"ok":true}` command sent to the followed session.
- `200 {"ok":false,"error":"no-session"}` valid command but nothing to send it to (no session, or no notification access).
- `200 {"ok":false,"error":"cannot-seek"}` `seek` to a player that does not accept seeks (no `PlaybackState.ACTION_SEEK_TO`, e.g. live streams) or reports no position.
- `400 {"ok":false,"error":"unknown-cmd"}` unknown command, malformed JSON or empty body.
- `400 {"ok":false,"error":"bad-arg"}` `seek` without a finite number `by`.
- `413 {"ok":false,"error":"too-large"}` body over 4096 characters.

`toggle` pauses when the session is playing, otherwise plays. `volup` / `voldown` move the followed session's volume one step (`MediaController.adjustVolume(ADJUST_RAISE / ADJUST_LOWER, 0)`: no system volume panel; for a local player that is the music stream, for a cast session the remote device). `seek`: `{"cmd":"seek","by":-10000}` moves playback by `by` milliseconds (signed, rounded to whole ms) from where it is now, clamped to `[0, dur]` (clamped only at 0 when dur is unknown; `TransportControls.seekTo`); a second seek within 4 s counts from the first one's target, because players report the new position late. Commands are fire-and-forget: poll `/v1/state` to see the effect.

Optional `src` (helper >= 0.1.3, plugin >= 0.1.3): a short text naming the input that caused the command, e.g. `{"cmd":"toggle","src":"menu playpause <- click/ring sys:0","t":"..."}`. It changes nothing in the answer; the helper writes every command (time, `cmd`, `src` or the `Origin` header, what was sent to which player, and the result; for `seek` the milliseconds and the outcome) plus every play-state change of the followed session to the activity list on its main screen (last 20, newest first). Refused command calls (wrong token, unknown command, bad seek) are listed too (a wrong-token line carries no `src`); the token never is. Helper 0.1.4 also lists audio routing changes there, in their own 20-line buffer shown under the command lines (audio mode, communication device, Bluetooth SCO, Bluetooth/LE outputs, output devices added or removed with the present ones at start as one line, music stream volume and mute, active players with usage and output device); it only reads them.

Plugin (0.1.3) use: every command comes from the tap menu (`prev`, `seek` by -10 s, `toggle`, `seek` by +10 s, `next`, `volup`, `voldown`) or, on the minimal screen, from the volume column (`volup` / `voldown`); see `plugin/README.md`.

## Other status codes

| code | when |
|---|---|
| 401 | token missing or wrong |
| 404 | unknown path (after the token check) `{"ok":false,"error":"not-found"}` |
| 405 | wrong method for a known path, `Allow` header set `{"ok":false,"error":"method-not-allowed"}` |
| 500 | internal error `{"ok":false,"error":"internal"}` |

## Not in v1

`like`, `canSeek`/`canLike` fields, absolute seek, WebSocket push. They are planned for later versions; `v` in `/v1/health` and the `/v1/` prefix are the extension points.
