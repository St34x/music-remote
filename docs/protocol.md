# Bridge protocol v1

HTTP/JSON between the glasses plugin (a WebView inside the Even app) and the Music Remote Helper app on the same phone.

- Base URL: `http://127.0.0.1:28901` (loopback only, the helper never listens on another address; port is a constant in the helper, `Config.PORT`).
- All bodies are UTF-8 JSON, `Content-Type: application/json; charset=utf-8`. Every response carries `Cache-Control: no-store`.
- The wire contract is implemented as one pure function (`ApiHandler`) and covered by JVM unit tests plus a real-socket test.

## Auth

- The helper creates a random 128-bit token on first start (32 lowercase hex characters) and shows it in its UI. "New token" replaces it at once; the old one stops working immediately.
- Every endpoint except `GET /v1/health` and `OPTIONS` needs the header `X-Bridge-Token: <token>`. Missing or wrong token: `401 {"ok":false,"error":"unauthorized"}` (the check runs before routing, so unknown paths also give 401 without a token). The header name is case-insensitive; the value is compared in constant time.
- The plugin stores the token once (for example with `bridge.setLocalStorage`) and sends it on every call.

## CORS

Every response, including errors, 204 and 304, carries:

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Headers: X-Bridge-Token, Content-Type
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Private-Network: true
Access-Control-Max-Age: 600
```

`OPTIONS <any path>` returns `204` with no body and needs no token (CORS preflight). Because the token is a custom header, a browser always preflights.

`Access-Control-Allow-Private-Network: true` answers Chromium's private-network preflight, which a public https page (for example the plugin hosted on GitHub Pages) triggers when it calls a loopback address. It grants nothing beyond CORS: every call except health still needs the token.

## Endpoints

### `GET /v1/health` (no token)

`200 {"ok":true,"v":1}`. Use it to tell "helper not running" from "token wrong".

### `GET /v1/state`

`200` with:

```json
{"rev":1792400000,"playing":true,"state":"playing","pkg":"com.google.android.apps.youtube.music","title":"Song","artist":"Artist","album":"Album","pos":83000,"dur":215000}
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

`no-access` and `none` keep the full shape with empty strings and zeros, for example `{"rev":1792400001,"playing":false,"state":"no-access","pkg":"","title":"","artist":"","album":"","pos":0,"dur":0}`.

Session choice: the controller whose package is the preferred player (`com.google.android.apps.youtube.music`, constant `Config.PREFERRED_PLAYER_PACKAGE`), else the first session that is playing, else the first session.

#### Cheap polling: `?since=<rev>`

`GET /v1/state?since=1792400000`: if the current `rev` equals `since`, the answer is `304` with an empty body (no JSON to parse). Anything else (different rev, missing, not a number) gives `200` with the full state. Since `pos` is extrapolated per response and `rev` does not move during plain playback, a client that wants a progress bar should keep the last `pos` and the time it arrived and extrapolate locally while `playing`, and re-sync from any `200`.

### `POST /v1/command`

Body: `{"cmd":"play"}` where `cmd` is one of `play`, `pause`, `toggle`, `next`, `prev` (exact, lower case). Extra keys are ignored.

- `200 {"ok":true}` command sent to the followed session.
- `200 {"ok":false,"error":"no-session"}` valid command but nothing to send it to (no session, or no notification access).
- `400 {"ok":false,"error":"unknown-cmd"}` unknown command, malformed JSON or empty body.
- `413 {"ok":false,"error":"too-large"}` body over 4096 characters.

`toggle` pauses when the session is playing, otherwise plays. The command is fire-and-forget: poll `/v1/state` to see the effect.

## Other status codes

| code | when |
|---|---|
| 401 | token missing or wrong |
| 404 | unknown path (after the token check) `{"ok":false,"error":"not-found"}` |
| 405 | wrong method for a known path, `Allow` header set `{"ok":false,"error":"method-not-allowed"}` |
| 500 | internal error `{"ok":false,"error":"internal"}` |

## Not in v1

`seek`, `like`, `canSeek`/`canLike` fields, WebSocket push. They are planned for later versions; `v` in `/v1/health` and the `/v1/` prefix are the extension points.
