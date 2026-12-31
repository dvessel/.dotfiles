// ControlEscape — tap control sends escape; hold control for normal chords.
// Double-tapping control sends nothing within the double-tap window, (default
// value of 0). Change the value to play nice with LaunchBar's Instant Send.
//
// config.json overrides the timing defaults. Apps associated with the bundle IDs
// listed in `doubleTapWindowIgnoreIds` ignores `doubleTapWindow` (their taps
// send escape immediately).

const obj = {}

// Defaults; config.json overrides each value independently.
const TAP_WINDOW_DEFAULT = 0.225    // config.json -> tapWindow
const DOUBLE_TAP_WINDOW_DEFAULT = 0 // config.json -> doubleTapWindow
const MODS = new Set(["cmd", "shift", "alt", "fn"])

// Returns { tapWindow, doubleTapWindow, doubleTapWindowIgnoreIds }.
// The last is a Set of bundle IDs that skip the double-tap window.
function loadConfig() {
  let cfg = null
  try {
    const text = hs.fs.read(__dirname + "/config.json")
    if (text) cfg = JSON.parse(text)
  } catch (err) {
    console.log("ControlEscape: config.json unreadable or invalid: " + (err?.message || err))
    cfg = null
  }
  if (cfg == null || typeof cfg !== "object") cfg = {}

  // Rejects non-numbers and non-finite values (e.g. 1e400 -> Infinity);
  // 0 is kept as a valid value.
  const num = (value, fallback) =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback

  // A negative tapWindow would never match, so clamp it to 0 (disabled)
  // rather than silently accepting a nonsensical value. A negative
  // doubleTapWindow is intentional: it takes the instant path.
  const tapWindow = Math.max(0, num(cfg.tapWindow, TAP_WINDOW_DEFAULT))
  const doubleTapWindow = num(cfg.doubleTapWindow, DOUBLE_TAP_WINDOW_DEFAULT)

  const doubleTapWindowIgnoreIds = new Set(
    (Array.isArray(cfg.doubleTapWindowIgnoreIds) ?
      cfg.doubleTapWindowIgnoreIds : [])
      .filter(id => typeof id === "string" && id.trim())
      .map(id => id.trim())
  )
  return { tapWindow, doubleTapWindow, doubleTapWindowIgnoreIds }
}

function focusedBundleID() {
  try {
    return hs.window.focusedWindow()?.application?.bundleID
      || hs.application.frontmost()?.bundleID
      || null
  } catch {
    return null
  }
}

obj.init = function () {
  // Idempotent while watchers are live; after stop() (which clears
  // _initialized and nulls the watchers) this recreates them, so a
  // config reload via hs.spoons.load() works.
  if (this._initialized && this.controlTap && this.keyDownEventTap) return
  if (this.controlTap) { hs.eventtap.removeWatcher(this.controlTap); this.controlTap = null }
  if (this.keyDownEventTap) { hs.eventtap.removeWatcher(this.keyDownEventTap); this.keyDownEventTap = null }
  this._initialized = true
  this._started = false
  this.lastFlags = []
  this.downTime = null
  this.passthru = []
  this.chorded = false
  this.pendingEscape = null
  this.doubleTapTimer = null
  this.secondTap = false
  const { tapWindow, doubleTapWindow, doubleTapWindowIgnoreIds } = loadConfig()
  this.tapWindow = tapWindow
  this.doubleTapWindow = doubleTapWindow
  this.doubleTapWindowIgnoreIds = doubleTapWindowIgnoreIds

  this.controlTap = hs.eventtap.addWatcher(
    [hs.eventtap.eventTypes.flagsChanged],
    (event) => {
      const flags = event.flags || []
      const ctrlNow = flags.includes("ctrl")
      const ctrlBefore = this.lastFlags.includes("ctrl")
      this.lastFlags = flags
      if (ctrlNow === ctrlBefore) return hs.eventtap.emit

      if (!ctrlBefore) {
        this.secondTap = !!this.pendingEscape
        if (this.secondTap) {
          this.doubleTapTimer?.stop()
          this.doubleTapTimer = null
          this.pendingEscape = null
        }
        this.downTime = hs.timer.secondsSinceEpoch()
        // Snapshot modifiers at ctrl-down, as other keyboard shortcuts do:
        // the combination is determined when ctrl is first pressed.
        // Modifiers added after ctrl (or released before ctrl) do not
        // change the captured set.
        this.passthru = flags.filter(m => MODS.has(m))
        this.chorded = false
      } else {
        if (this.secondTap) {
          this.secondTap = false
        } else if (
          !this.chorded && this.downTime !== null &&
          hs.timer.secondsSinceEpoch() - this.downTime < this.tapWindow
        ) {
          if (this.doubleTapWindowIgnoreIds.has(focusedBundleID()) ||
              !(this.doubleTapWindow > 0)) {
            // Instant: listed app, or no positive window configured
            // (0 or less). No timer, escape sent synchronously.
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
        this.downTime = null
      }
      return hs.eventtap.emit
    }
  )

  this.keyDownEventTap = hs.eventtap.addWatcher(
    [
      hs.eventtap.eventTypes.keyDown,
      hs.eventtap.eventTypes.leftMouseDown,
      hs.eventtap.eventTypes.rightMouseDown,
      hs.eventtap.eventTypes.otherMouseDown,
    ],
    (event) => {
      if (this.downTime !== null) this.chorded = true
      return hs.eventtap.emit
    }
  )
  if (!this.controlTap || !this.keyDownEventTap) {
    if (this.controlTap) { hs.eventtap.removeWatcher(this.controlTap); this.controlTap = null }
    if (this.keyDownEventTap) { hs.eventtap.removeWatcher(this.keyDownEventTap); this.keyDownEventTap = null }
    this._initialized = false
    console.log("ControlEscape: failed to create event taps")
    return
  }
}

obj.start = function () {
  if (!this.controlTap || !this.keyDownEventTap) this.init()
  if (!this.controlTap || !this.keyDownEventTap || this._started) return
  this.controlTap.start()
  this.keyDownEventTap.start()
  this._started = true
}

obj.stop = function () {
  this._started = false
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
