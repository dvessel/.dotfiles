// ControlEscape regression harness.
//
// Run: /opt/homebrew/bin/node test.js   (from this directory)
// Mocks `hs` (eventtap / timer / fs / window / application) and drives
// the real init.js through gesture sequences. Exits non-zero on failure.

const fs = require('fs');
const path = require('path');
const SPOON = path.join(__dirname, 'init.js');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}
function strokesEqual(a, b) {
  return JSON.stringify(a.map(s => s.mods)) === JSON.stringify(b.map(e => e.mods))
    && a.length === b.length && a.every(s => s.key === 'escape');
}

function makeHarness() {
  let now = 1000;
  let timers = [];
  let watchers = [];
  let strokes = [];
  let currentApp = 'com.example.app';
  let configText = null; // if set, overrides hs.fs.read
  const hs = {
    fs: {
      read(p) {
        if (configText !== null) return configText;
        try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
      }
    },
    timer: {
      secondsSinceEpoch: () => now,
      doAfter(sec, cb) {
        const t = { fireAt: now + sec, cb, stopped: false, stop() { this.stopped = true; } };
        timers.push(t);
        return t;
      }
    },
    eventtap: {
      eventTypes: { flagsChanged: 1, keyDown: 2, leftMouseDown: 3, rightMouseDown: 4, otherMouseDown: 5 },
      emit: true, consume: false,
      addWatcher(types, cb) {
        const w = { types, cb, started: false, start() { this.started = true; }, stop() { this.started = false; } };
        watchers.push(w);
        return w;
      },
      removeWatcher(w) { w.stop(); watchers = watchers.filter(x => x !== w); },
      keyStroke(mods, key) { strokes.push({ mods: [...mods], key, at: now }); }
    },
    window: { focusedWindow: () => ({ application: { bundleID: currentApp } }) },
    application: { frontmost: () => ({ bundleID: currentApp }) }
  };
  function advance(dt) {
    const target = now + dt;
    while (true) {
      const due = timers.filter(t => !t.stopped && t.fireAt <= target)
        .sort((a, b) => a.fireAt - b.fireAt)[0];
      if (!due) break;
      now = due.fireAt; due.stopped = true; due.cb();
    }
    now = target;
  }
  function flags(f) {
    const w = watchers.find(w => w.types.includes(1) && w.started);
    if (w) w.cb({ flags: f });
  }
  function keyDown() {
    const w = watchers.find(w => w.types.includes(2) && w.started);
    if (w) w.cb({});
  }
  function mouseDown() {
    const w = watchers.find(w => w.types.includes(3) && w.started);
    if (w) w.cb({});
  }
  function tapCtrl(dt = 0.1) { flags(['ctrl']); advance(dt); flags([]); }
  function load({ start = true } = {}) {
    delete require.cache[SPOON];
    global.hs = hs;
    const obj = require(SPOON);
    obj.init();
    if (start) obj.start();
    return obj;
  }
  return {
    hs, advance, flags, keyDown, mouseDown, tapCtrl, load,
    strokes: () => strokes,
    watcherCount: () => watchers.length,
    setApp(a) { currentApp = a; },
    setConfig(text) { configText = text; },
    clearStrokes() { strokes = []; timers = []; }
  };
}
function expectStrokes(name, h, expected) {
  check(name, strokesEqual(h.strokes(), expected),
    `got ${JSON.stringify(h.strokes().map(s => s.mods))}, want ${JSON.stringify(expected.map(e => e.mods))}`);
}
const plain = { mods: [], key: 'escape' };

// 1. Plain single tap: delayed by doubleTapWindow (0.4 in config.json)
{
  const h = makeHarness(); h.load();
  h.tapCtrl();
  check('1a plain tap: nothing before timer fires', h.strokes().length === 0);
  h.advance(0.5);
  expectStrokes('1b plain single tap', h, [plain]);
}
// 2. Cmd before Ctrl
{
  const h = makeHarness(); h.load();
  h.flags(['cmd']); h.advance(0.05); h.flags(['cmd', 'ctrl']); h.advance(0.1);
  h.flags(['cmd']); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('2 cmd-before-ctrl', h, [{ mods: ['cmd'], key: 'escape' }]);
}
// 3. Cmd after Ctrl: modifiers are snapshotted at ctrl-down, so a
//    modifier added after ctrl is not carried (like other shortcuts).
{
  const h = makeHarness(); h.load();
  h.flags(['ctrl']); h.advance(0.05); h.flags(['ctrl', 'cmd']); h.advance(0.1);
  h.flags(['cmd']); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('3 cmd-after-ctrl (down snapshot)', h, [plain]);
}
// 4. Cmd present at ctrl-down but released before ctrl is released:
//    still carried, because the snapshot was taken at ctrl-down.
{
  const h = makeHarness(); h.load();
  h.flags(['cmd']); h.advance(0.05); h.flags(['cmd', 'ctrl']); h.advance(0.05);
  h.flags(['ctrl']); h.advance(0.1); h.flags([]); h.advance(0.5);
  expectStrokes('4 cmd-released-before-ctrl (down snapshot)', h, [{ mods: ['cmd'], key: 'escape' }]);
}
// 5. Shift pressed after Ctrl: not carried (down snapshot).
{
  const h = makeHarness(); h.load();
  h.flags(['ctrl']); h.advance(0.05); h.flags(['ctrl', 'shift']); h.advance(0.1);
  h.flags(['shift']); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('5 shift-after-ctrl (down snapshot)', h, [plain]);
}
// 6. Chord: ctrl-R
{
  const h = makeHarness(); h.load();
  h.flags(['ctrl']); h.advance(0.05); h.keyDown(); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('6 ctrl-R chord', h, []);
}
// 7. Chord: ctrl-click
{
  const h = makeHarness(); h.load();
  h.flags(['ctrl']); h.advance(0.05); h.mouseDown(); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('7 ctrl-click chord', h, []);
}
// 8. Hold longer than tapWindow
{
  const h = makeHarness(); h.load();
  h.flags(['ctrl']); h.advance(0.3); h.flags([]); h.advance(0.5);
  expectStrokes('8 hold 0.3s', h, []);
}
// 9. Double tap within window sends nothing
{
  const h = makeHarness(); h.load();
  h.tapCtrl(0.1); h.advance(0.15); h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('9 double tap', h, []);
}
// 10. Two taps with gap > doubleTapWindow send two escapes
{
  const h = makeHarness(); h.load();
  h.tapCtrl(0.1); h.advance(0.45); h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('10 two taps gap>0.4', h, [plain, plain]);
}
// 11. Triple tap sends exactly one escape
{
  const h = makeHarness(); h.load();
  for (let i = 0; i < 3; i++) { h.tapCtrl(0.1); h.advance(0.15); }
  h.advance(0.5);
  expectStrokes('11 triple tap', h, [plain]);
}
// 12. Ignore-list app sends immediately on release
{
  const h = makeHarness(); h.setApp('com.apple.Terminal'); h.load();
  h.tapCtrl(0.1);
  expectStrokes('12 Terminal tap is immediate', h, [plain]);
}
// 13. Second tap as a chord cancels the pending escape
{
  const h = makeHarness(); h.load();
  h.tapCtrl(0.1); h.advance(0.1);
  h.flags(['ctrl']); h.advance(0.05); h.keyDown(); h.advance(0.05); h.flags([]); h.advance(0.5);
  expectStrokes('13 first tap + second chord', h, []);
}
// 14. Reload: shutdown() then init()+start() (hs.spoons.load path) — regression
{
  const h = makeHarness(); const obj = h.load();
  let ok = true;
  try { obj.shutdown(); obj.init(); obj.start(); } catch (e) { ok = false; console.log('  reload threw:', e); }
  check('14a reload init+start does not throw', ok);
  h.clearStrokes();
  h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('14b tap works after reload', h, [plain]);
}
// 15. stop() then start() without re-init — regression
{
  const h = makeHarness(); const obj = h.load();
  let ok = true;
  try { obj.stop(); obj.start(); } catch (e) { ok = false; console.log('  stop->start threw:', e); }
  check('15a stop->start does not throw', ok);
  h.clearStrokes();
  h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('15b tap works after stop->start', h, [plain]);
}
// 16. Double init / double start are idempotent
{
  const h = makeHarness(); const obj = h.load();
  obj.init(); obj.start();
  check('16 double init/start keeps exactly 2 watchers', h.watcherCount() === 2,
    `watchers=${h.watcherCount()}`);
  h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('16b tap still sends exactly one escape', h, [plain]);
}
// 17. Config parsing: defaults, clamping, filtering
function configCase(name, text, want) {
  const h = makeHarness(); h.setConfig(text);
  const obj = h.load({ start: false });
  const got = { tapWindow: obj.tapWindow, doubleTapWindow: obj.doubleTapWindow,
    ignoreIds: [...obj.doubleTapWindowIgnoreIds], noEscapeIds: [...obj.noEscapeIds] };
  check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
configCase('17a negative tapWindow clamped to 0', '{"tapWindow": -1, "doubleTapWindow": -5}',
  { tapWindow: 0, doubleTapWindow: -5, ignoreIds: [], noEscapeIds: [] });
configCase('17b invalid JSON falls back to defaults', '{oops',
  { tapWindow: 0.225, doubleTapWindow: 0, ignoreIds: [], noEscapeIds: [] });
configCase('17c non-finite tapWindow falls back', '{"tapWindow": 1e400}',
  { tapWindow: 0.225, doubleTapWindow: 0, ignoreIds: [], noEscapeIds: [] });
configCase('17d ignoreIds filtered/deduped',
  '{"doubleTapWindowIgnoreIds": [" com.apple.Terminal ", "", 42, null, "com.apple.Terminal"]}',
  { tapWindow: 0.225, doubleTapWindow: 0, ignoreIds: ['com.apple.Terminal'], noEscapeIds: [] });
configCase('17e noEscapeIds filtered/deduped',
  '{"noEscapeIds": [" com.example.noescape ", "", 42, null, "com.example.noescape"]}',
  { tapWindow: 0.225, doubleTapWindow: 0, ignoreIds: [], noEscapeIds: ['com.example.noescape'] });
configCase('17f non-array noEscapeIds falls back to empty',
  '{"noEscapeIds": "com.example.noescape"}',
  { tapWindow: 0.225, doubleTapWindow: 0, ignoreIds: [], noEscapeIds: [] });
// 18. doubleTapWindow <= 0 sends immediately
{
  const h = makeHarness(); h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0}'); h.load();
  h.tapCtrl(0.1);
  expectStrokes('18 doubleTapWindow 0 is immediate', h, [plain]);
}
// 19. noEscapeIds app: no escape, immediate or deferred
{
  const h = makeHarness();
  h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0.4, "noEscapeIds": ["com.example.noescape"]}');
  h.setApp('com.example.noescape'); h.load();
  h.tapCtrl(0.1);
  check('19a noEscape tap: nothing immediately', h.strokes().length === 0);
  h.advance(0.5);
  expectStrokes('19b noEscape tap: nothing after doubleTapWindow', h, []);
}
// 20. noEscapeIds takes precedence over doubleTapWindowIgnoreIds and
//     doubleTapWindow <= 0 (both would otherwise send immediately).
{
  const h = makeHarness();
  h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0, "doubleTapWindowIgnoreIds": ["com.example.noescape"], "noEscapeIds": ["com.example.noescape"]}');
  h.setApp('com.example.noescape'); h.load();
  h.tapCtrl(0.1);
  expectStrokes('20 noEscape overrides ignore-list + doubleTapWindow 0', h, []);
}
// 21. noEscapeIds leaves other apps alone
{
  const h = makeHarness();
  h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0.4, "noEscapeIds": ["com.example.noescape"]}');
  h.setApp('com.example.noescape'); h.load();
  h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('21a noEscape app sends nothing', h, []);
  h.setApp('com.example.app'); h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('21b other app still sends escape', h, [plain]);
}
// 22. The app focused at ctrl-up governs (same as doubleTapWindowIgnoreIds).
{
  const h = makeHarness();
  h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0.4, "noEscapeIds": ["com.example.noescape"]}');
  h.load(); // default app: com.example.app
  h.flags(['ctrl']); h.advance(0.05); h.setApp('com.example.noescape'); h.flags([]); h.advance(0.5);
  expectStrokes('22 switch to noEscape app before ctrl-up', h, []);
  h.setApp('com.example.noescape'); h.flags(['ctrl']); h.advance(0.05);
  h.setApp('com.example.app'); h.flags([]); h.advance(0.5);
  expectStrokes('22b switch away before ctrl-up sends escape', h, [plain]);
}
// 23. Second tap in a noEscape app cancels the first tap's pending escape
//     and sends nothing itself.
{
  const h = makeHarness();
  h.setConfig('{"tapWindow": 0.225, "doubleTapWindow": 0.4, "noEscapeIds": ["com.example.noescape"]}');
  h.load();
  h.tapCtrl(0.1); h.advance(0.15); // first tap parks a pending escape
  h.setApp('com.example.noescape'); h.tapCtrl(0.1); h.advance(0.5);
  expectStrokes('23 second tap in noEscape app', h, []);
}

console.log(failures ? `\n${failures} failure(s)` : '\nAll tests passed');
process.exit(failures ? 1 : 0);
