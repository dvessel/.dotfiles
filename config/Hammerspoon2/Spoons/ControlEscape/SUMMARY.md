# ControlEscape — Hammerspoon 2 Port: Summary

Port of Jason Rudolph's ControlEscape.spoon (v1, Lua) to Hammerspoon 2
(JavaScript), with a configurable double-tap window, per-app exceptions,
and per-app no-escape lists.

## Required behavior

1. **Tap control** → send `escape`, with modifiers present when control
   is pressed carried along (snapshot at ctrl-down; so ⌘⌃ sends
   command-escape, ⌥⌃ sends alt-escape).
2. **Control chords** (ctrl-R, ctrl-click) → normal control behavior;
   no escape is sent.
3. **Control held alone** → nothing happens (no passthrough needed; control
   is still registered when combined with other keys or the mouse).
4. **LaunchBar compatibility** → control events must pass through untouched
   so LaunchBar's Instant Send (double-tap control) keeps working. A
   double-tap must send **no escape** — an escape between the two taps makes
   Instant Send unreliable.
5. **No app targeting** → the escape is posted globally (no app target), so
   the OS routes it to whatever window actually has focus, even when that
   window is owned by a background app (e.g. a scratch terminal).
6. **No-escape apps** → a tap in a bundle ID listed in `noEscapeIds` never
   emits escape: neither immediately on release nor deferred via the
   double-tap timer. The app is judged by focus at ctrl-up (as with
   `doubleTapWindowIgnoreIds`), and the list takes precedence over both
   `doubleTapWindowIgnoreIds` and `doubleTapWindow <= 0`.

## Current design

- **Module structure**: a Hammerspoon 2 JavaScript module built on
  `hs.eventtap.addWatcher`, `hs.timer`, and `hs.eventtap.emit`. Config
  lives in `~/.config/Hammerspoon2/Spoons/ControlEscape/`.
- **Passthrough**: control events pass through untouched rather than being
  consumed, so LaunchBar sees the taps. The brief control blip from a lone
  tap is harmless.
- **Global escape delivery**: `hs.eventtap.keyStroke(mods, "escape")` with
  no app target. The escape event carries the held modifiers in its own
  flags, so no synthetic modifier press is needed. `mods` (`passthru`)
  are snapshotted at ctrl-*down*, as other keyboard shortcuts do:
  the combination is determined when ctrl is first pressed, so a
  modifier added after ctrl is not carried and one present at
  ctrl-down is carried even if released before ctrl.
- **Reload lifecycle**: `init()` is idempotent while watchers are live;
  `stop()`/`shutdown()` clear `_initialized` and null the watchers, so a
  subsequent `hs.spoons.load()` (config reload) recreates them and
  re-reads `config.json`. `start()` is guarded against missing or
  already-started watchers.
- **Tap-vs-hold**: decided by a timestamp comparison at ctrl-up
  (`tapWindow`, default 0.225 s) — no timer involved.
- **Chord detection**: a watcher on keyDown and mouse-down events marks
  "chorded" while control is held, suppressing the escape for ctrl-R etc.
- **Single-vs-double**: one timer only. On a tap the escape is parked; a
  second ctrl-down within `doubleTapWindow` cancels it and suppresses the
  second tap's escape too, so a double-tap sends nothing. Two separate taps
  (gap > window) each send an escape. If `doubleTapWindow` is ≤ 0, no timer
  is started and the escape is sent synchronously on ctrl-up.
  See **Testing** below for the `test.js` harness.
- **Config file**: `config.json` (next to `init.js`) is read once at init
  via `hs.fs.read` + `JSON.parse` and cached; edits require a config
  reload. Parse errors are logged to the console. The structure is shallow:
  - `tapWindow` (default 0.225) and `doubleTapWindow` (default 0 = no
    window, escape sent immediately). Each value is optional; missing,
    non-numeric, or non-finite entries fall back to the defaults
    independently. `doubleTapWindow` only takes effect when it is a
    positive number. A negative `tapWindow` is clamped to 0 (disabled);
    a negative `doubleTapWindow` takes the instant path.
  - `doubleTapWindowIgnoreIds` — bundle IDs for which the double-tap
    window is ignored: a tap sends escape immediately on release, with no
    double-tap suppression. The window applies to every app on its own;
    the list is purely an exception mechanism. Empty/missing means no
    exceptions. Non-string/blank entries are filtered out. Current
    entries: `com.apple.Terminal`, `com.mitchellh.ghostty`,
    `com.neovide.neovide`, `com.vscodium`, `md.obsidian`.
  - `noEscapeIds` — bundle IDs that never emit escape for a control tap
    (see Required behavior 6). Empty/missing means no apps are excluded.
    Non-string/blank entries are filtered out, as with
    `doubleTapWindowIgnoreIds`. Current entries: none (`[]`).

  Note: JSON has no comments, so this section serves as the config
  documentation.

## Differences from v1 (Lua)

- **Language/API**: rewritten in JavaScript against the Hammerspoon 2 API
  (`hs.eventtap.addWatcher`; `hs.timer.secondsSinceEpoch()` replaces
  `hs.timer.getSeconds()`).
- **Configurability**: `tapWindow` and `doubleTapWindow` are configurable
  via `config.json` instead of hardcoded constants, with defaults in
  `init.js`.
- **Per-app exceptions**: `doubleTapWindowIgnoreIds` lets listed bundle IDs
  skip the double-tap window entirely (their taps send escape immediately),
  and `noEscapeIds` lets listed bundle IDs never emit escape at all;
  v1 had no app targeting.
- **Synchronous instant path**: when `doubleTapWindow` is ≤ 0 the escape is
  posted immediately on ctrl-up with no timer, rather than via a
  zero-delay timer.

## Testing

`test.js` is a Node regression harness — it is **not** loaded by
Hammerspoon. It mocks `hs` (`eventtap`, `timer`, `fs`, `window`,
`application`) and drives the real `init.js` through gesture sequences,
printing PASS/FAIL per check and exiting non-zero on failure.

```sh
cd config/Hammerspoon2/Spoons/ControlEscape
/opt/homebrew/bin/node test.js
```

It covers 35 checks: plain, modified (in both press orders, per the
ctrl-down snapshot), chorded (key and mouse), and held taps; single,
double, and triple taps against the double-tap window; ignore-list
apps sending immediately; `noEscapeIds` apps never emitting escape
(including precedence over the ignore-list / `doubleTapWindow: 0`,
focus-at-ctrl-up, and cancellation of a pending escape); reload
(`shutdown()` → `init()` → `start()`) and `stop()` → `start()`; double
`init()`/`start()` idempotence; `doubleTapWindow: 0` immediacy; and
config fallbacks (negative `tapWindow` clamp, invalid JSON, non-finite
values, and `doubleTapWindowIgnoreIds` / `noEscapeIds` filtering).

## Files

- `init.js` — the spoon.
- `config.json` — config keys: `tapWindow`, `doubleTapWindow`,
  `doubleTapWindowIgnoreIds`, `noEscapeIds` (see above).
- `spoon.json` — metadata.
- `test.js` — Node regression harness mocking `hs`; run with
  `/opt/homebrew/bin/node test.js` from this directory.

## Origin

Lineage of this functionality:

1. **arbelt** first posted it as a gist in October 2016 — "Hammerspoon
   config to send escape on short ctrl press":
   https://gist.github.com/arbelt/b91e1f38a0880afb316dd5b5732759f1
2. **jasoncodes** expanded it in his dotfiles to avoid sending escape when
   other keys are tapped while control is held:
   https://github.com/jasoncodes/dotfiles/blob/ac9f3ac/hammerspoon/control_escape.lua
3. **Jason Rudolph** adapted both into the
   [ControlEscape.spoon](https://github.com/jasonrudolph/ControlEscape.spoon)
   repo, which this Hammerspoon 2 port is based on.
