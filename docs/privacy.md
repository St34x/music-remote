# Privacy policy: Music Remote

Last updated: 2026-12-14 (plugin 0.1.2, helper 0.1.2)

Music Remote is a glasses plugin plus a small Android helper app (Music Remote Helper). Both run
on your phone. **No data leaves your phone.** The project has no server, no account, no
analytics, no advertising and no crash reporting.

## What the apps process

- **Now-playing information** (track title, artist, play state, position, duration) is read by the
  helper from Android's media session of the player you use (for example YouTube Music). It is
  handed to the glasses plugin on the same phone and shown on your glasses. It is held in memory
  only and is not written to storage, not logged and not sent anywhere.
- **Playback commands** (play/pause, next, previous) go from your glasses or ring through the
  plugin and the helper to your player.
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
- The helper's server listens on `127.0.0.1` only and makes no network requests of its own.
- No other servers are contacted and no internet access is used.

## Permissions

- Plugin: **network**, only for the loopback address above.
- Helper: notification access (Android requires it for reading media sessions; the helper's
  listener is empty and reads no notifications), a foreground service notification, start after
  reboot, and the INTERNET permission (Android requires it to open the loopback listening socket).

## Sharing and retention

Nothing is shared with anyone and nothing is retained beyond the token described above.
Uninstalling the helper and the plugin removes everything.

## Children

The apps do not collect personal data from anyone, including children.

## Contact and changes

Questions and issues: https://github.com/St34x/music-remote/issues

If this policy changes, the new text is published in this repository (`docs/privacy.md`) with a
new "last updated" date. Even Realities, G2, R1 and YouTube Music are trademarks of their owners
and are named only to describe compatibility; Music Remote is an independent project.
