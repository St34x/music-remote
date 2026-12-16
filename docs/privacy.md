# Privacy policy: Music Remote

Last updated: 2026-12-16 (plugin 0.1.7, helper 0.1.6)

Music Remote is a glasses plugin plus a small Android helper app (Music Remote Helper). Both run
on your phone. **No data leaves your phone.** The project has no server, no account, no
analytics, no advertising and no crash reporting.

## What the apps process

- **Now-playing information** (track title, artist, play state, position, duration and the
  player's volume) is read by the helper from Android's media session of the player you use (for
  example YouTube Music). It is handed to the glasses plugin on the same phone and shown on your
  glasses. It is held in memory only and is not written to storage and not sent anywhere.
- **Album art** (helper 0.1.6). The helper reads the current track's cover picture from the media
  session of your player (the pictures the player itself publishes with the track; if the player
  gives none, a local `content://` picture only when Android lets the helper open it without any
  extra permission). It never downloads a picture from the internet: web addresses of covers are
  ignored. The helper shrinks the picture (at most 512 px, at most 512 KB), keeps it in memory for
  the current track only, and hands it to the plugin on the same phone when the plugin asks
  (`127.0.0.1`, only with the pairing token). The plugin shows it on its phone page and (plugin
  0.1.7) as a small greyscale picture on your glasses: it converts the picture in memory on the
  phone and sends only that greyscale version to the glasses, the same way as the track text. The
  picture is never written to storage, never sent anywhere else, and is dropped when the track
  changes or the helper process ends.
- **Playback commands** (play/pause, next, previous, seek, volume up and down) go from your
  glasses or ring through the plugin and the helper to your player.
- **The helper's on-screen diagnostics log.** To help find out why music paused or the sound
  moved, the helper lists on its own screen the last 20 events, newest first: every command it
  received (with the input that caused it and what was sent to the player), commands it refused
  (a call without a valid token, an unknown command, a bad seek), play-state changes of the
  followed player, server start and stop, and, in a second list of 20, changes of the audio route
  (audio mode, communication device, Bluetooth, output devices being added or removed with their
  device names, music volume and mute, the apps Android reports as playing). Track titles and
  artists are not written to it, and the helper never changes the route or volume on its own.
  The log is kept in memory on your phone only: it is not written to storage, never sent
  anywhere, and is gone when the helper process ends. Nothing is shared unless you copy a line
  yourself, for example into a bug report.
- **Pairing token.** The helper generates a random token on your phone. You paste it once into the
  plugin's phone page. The token is stored locally on your phone: in the Even app's plugin storage
  and in the plugin page's local storage. The helper keeps its copy in its own app storage. The
  token is never sent to any server and never appears in logs or in the diagnostics report.
  "New token" in the helper revokes the old one; clearing the Even app's data or the helper's data
  removes the stored copies.

## Network

- The plugin talks only to `http://127.0.0.1:28901`, the helper on the same phone (loopback).
  Other devices on your network cannot reach it. This is the single entry in the plugin's network
  whitelist.
- The helper's server listens on `127.0.0.1` only and makes no network requests of its own (album art
  included: it is read from the media session, never fetched from a web address).
- No other servers are contacted and no internet access is used. One exception you start
  yourself: "Download helper" in the plugin's Settings asks your phone to open the helper's
  download page address in your browser (or copies the address for you); the plugin itself does
  not load it.

## Permissions

- Plugin: **network**, only for the loopback address above.
- Helper:
  - **Notification access.** Android requires it for reading media sessions; the helper's
    listener is empty and reads no notifications.
  - **Foreground service** (and its notification), so the helper keeps running while the glasses
    use it.
  - **Start after reboot**, only while its server switch is on.
  - **INTERNET.** Android requires it to open the loopback listening socket; the helper makes no
    connection to the internet.

## Sharing and retention

Nothing is shared with anyone and nothing is retained beyond the token described above (the
diagnostics log and the now-playing information live in memory only). Uninstalling the helper and
the plugin removes everything.

## Children

The apps do not collect personal data from anyone, including children.

## Contact and changes

Questions and issues: https://github.com/St34x/music-remote/issues

If this policy changes, the new text is published in this repository (`docs/privacy.md`) with a
new "last updated" date.

## Terms

- Music Remote and Music Remote Helper are provided "as is", without warranty of any kind. Use
  them at your own risk.
- Both are open source under the Apache License 2.0
  (https://github.com/St34x/music-remote/blob/main/LICENSE). Third-party notices:
  `THIRD_PARTY_NOTICES.txt` in the same repository.
- Music Remote is an independent project. It is not affiliated with, endorsed by or sponsored by
  Google, YouTube or Even Realities. "YouTube Music", "Even Realities", "G2" and "R1" are
  trademarks of their owners and are named only to describe compatibility.
