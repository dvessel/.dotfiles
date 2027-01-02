// ControlEscape — tap control sends escape; hold control for normal chords.
// Double-tapping control sends nothing within doubleTapWindow (default 0),
// keeping LaunchBar Instant Send reliable. config.json overrides the
// defaults; bundle IDs in doubleTapWindowIgnoreIds skip the window, and
// bundle IDs in noEscapeIds never emit escape at all.

const obj = {}

// Defaults; config.json overrides each value independently.
const TAP_WINDOW_DEFAULT = 0.225    // config.json -> tapWindow
const DOUBLE_TAP_WINDOW_DEFAULT = 0 // config.json -> doubleTapWindow
const MODS = new Set(["cmd", "shift", "alt", "fn"])

function loadConfig() {
  let cfg = {}
  try {
    const text = hs.fs.read(__dirname + "/config.json")
    if (text) cfg = JSON.parse(text)
  } catch (err) {
    console.log("ControlEscape: config.json unreadable or invalid: " + (err?.message || err))
  }
  if (!cfg || typeof cfg !== "object") cfg = {}

  const num = (value, fallback) =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback
  const idSet = value => new Set(
    (Array.isArray(value) ? value : [])
      .filter(id => typeof id === "string" && id.trim())
      .map(id => id.trim())
  )

  return {
    // A negative tapWindow would never match; clamp to 0 (disabled).
    tapWindow: Math.max(0, num(cfg.tapWindow, TAP_WINDOW_DEFAULT)),
    doubleTapWindow: num(cfg.doubleTapWindow, DOUBLE_TAP_WINDOW_DEFAULT),
    doubleTapWindowIgnoreIds: idSet(cfg.doubleTapWindowIgnoreIds),
    // Apps in noEscapeIds never emit escape: no immediate or deferred
    // keystroke is sent for a tap in them. Takes precedence over
    // doubleTapWindowIgnoreIds and doubleTapWindow <= 0.
    noEscapeIds: idSet(cfg.noEscapeIds),
  }
}

function focusedBundleID() {
  try {
    return hs.window.focusedWindow()?.application?.bundleID
      || hs.application.frontmost()?.bundleID || null
  } catch {
    return null
  }
}

obj.init = function () {
  if (this._initialized) return
  this.lastFlags = []
  this.downTime = null
  this.passthru = []
  this.chorded = false
  this.pendingEscape = null
  this.doubleTapTimer = null
  this.secondTap = false
  Object.assign(this, loadConfig())

  this.controlTap = hs.eventtap.addWatcher(
    [hs.eventtap.eventTypes.flagsChanged],
    (event) => {
      const flags = event.flags || []
      const ctrlNow = flags.includes("ctrl")
      if (ctrlNow === this.lastFlags.includes("ctrl")) {
        this.lastFlags = flags
        return hs.eventtap.emit
      }
      this.lastFlags = flags

      if (ctrlNow) { // ctrl down
        this.secondTap = !!this.pendingEscape
        if (this.secondTap) {
          this.doubleTapTimer?.stop()
          this.doubleTapTimer = null
          this.pendingEscape = null
        }
        this.downTime = hs.timer.secondsSinceEpoch()
        this.passthru = flags.filter(m => MODS.has(m)) // snapshot at ctrl-down
        this.chorded = false
      } else { // ctrl up
        const bundleID = focusedBundleID()
        if (!this.secondTap && !this.chorded && this.downTime !== null &&
            hs.timer.secondsSinceEpoch() - this.downTime < this.tapWindow &&
            !this.noEscapeIds.has(bundleID)) {
          if (this.doubleTapWindowIgnoreIds.has(bundleID) ||
              this.doubleTapWindow <= 0) {
            hs.eventtap.keyStroke(this.passthru, "escape")
          } else {
            this.pendingEscape = this.passthru
            this.doubleTapTimer?.stop()
            this.doubleTapTimer = hs.timer.doAfter(this.doubleTapWindow, () => {
              this.doubleTapTimer = null
              if (this.pendingEscape) {
                hs.eventtap.keyStroke(this.pendingEscape, "escape")
                this.pendingEscape = null
              }
            })
          }
        }
        this.secondTap = false
        this.downTime = null
      }
      return hs.eventtap.emit
    }
  )

  this.keyDownEventTap = hs.eventtap.addWatcher(
    [hs.eventtap.eventTypes.keyDown, hs.eventtap.eventTypes.leftMouseDown,
     hs.eventtap.eventTypes.rightMouseDown, hs.eventtap.eventTypes.otherMouseDown],
    () => {
      if (this.downTime !== null) this.chorded = true
      return hs.eventtap.emit
    }
  )

  if (!this.controlTap || !this.keyDownEventTap) {
    this.stop()
    console.log("ControlEscape: failed to create event taps")
    return
  }
  this._initialized = true
}

obj.start = function () {
  if (!this._initialized) this.init()
  if (!this.controlTap || !this.keyDownEventTap) return
  this.controlTap.start()
  this.keyDownEventTap.start()
}

obj.stop = function () {
  this._initialized = false
  if (this.controlTap) { hs.eventtap.removeWatcher(this.controlTap); this.controlTap = null }
  if (this.keyDownEventTap) { hs.eventtap.removeWatcher(this.keyDownEventTap); this.keyDownEventTap = null }
  this.doubleTapTimer?.stop()
  this.doubleTapTimer = null
  this.pendingEscape = null
  this.secondTap = false
  this.chorded = false
  this.downTime = null
  this.lastFlags = []
  this.passthru = []
}

obj.shutdown = function () { this.stop() }

module.exports = obj
