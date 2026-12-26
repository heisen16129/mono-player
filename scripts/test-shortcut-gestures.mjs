import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['src/mono-web/src/plugins/shortcuts/runtime.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { listenForShortcuts } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
class Target {
  events = new Map();
  addEventListener(name, callback) { const callbacks = this.events.get(name) ?? new Set(); callbacks.add(callback); this.events.set(name, callbacks); }
  removeEventListener(name, callback) { this.events.get(name)?.delete(callback); }
  fire(name, payload = {}) { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...payload }; for (const callback of this.events.get(name) ?? []) callback(event); return event; }
}
let now = 0, serial = 0;
const timers = new Map();
function schedule(fn, delay, repeat = false) { const id = ++serial; timers.set(id, { fn, time: now + delay, delay, repeat }); return id; }
function advance(ms) { const end = now + ms; while (true) { const selected = [...timers].filter(([, t]) => t.time <= end).sort((a, b) => a[1].time - b[1].time)[0]; if (!selected) break; const [id, timer] = selected; now = timer.time; if (timer.repeat) timer.time += timer.delay; else timers.delete(id); timer.fn(); } now = end; }
const win = new Target(); win.setTimeout = (fn, ms) => schedule(fn, ms); win.setInterval = (fn, ms) => schedule(fn, ms, true); win.clearTimeout = win.clearInterval = id => timers.delete(id);
globalThis.window = win; globalThis.document = new Target(); globalThis.HTMLElement = class {};
const key = { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, repeat: false };
const down = () => document.fire('keydown', key); const up = () => win.fire('keyup', key);
const action = (id, trigger, repeatWhileHeld = false) => ({ id, trigger, shortcut: 'Ctrl+Right', repeatWhileHeld });
const events = [];
let bindings = [action('single', 'keyboard')];
const stop = listenForShortcuts({ enabled: { value: true }, findServiceShortcut: (_key, trigger = 'keyboard') => bindings.find(b => b.trigger === trigger), invoke: b => events.push(b.id) });
down(); advance(700); assert.deepEqual(events, []); up(); assert.deepEqual(events.splice(0), ['single']);
bindings = [action('single', 'keyboard'), action('double', 'double'), action('hold', 'hold', true)];
down(); advance(30); up(); advance(249); assert.deepEqual(events, []); advance(1); assert.deepEqual(events.splice(0), ['single']);
down(); advance(15); up(); advance(100); down(); assert.deepEqual(events, ['double']); advance(600); up(); advance(300); assert.deepEqual(events.splice(0), ['double']);
down(); advance(499); assert.deepEqual(events, []); advance(1); assert.deepEqual(events, ['hold']); advance(200); assert.deepEqual(events, ['hold', 'hold', 'hold']); up(); advance(500); assert.deepEqual(events.splice(0), ['hold', 'hold', 'hold']);
down(); advance(100); win.fire('blur'); advance(1000); assert.deepEqual(events, []); stop();
console.log('MONO_IN_APP_SHORTCUT_GESTURES_PASS: single on release, double arbitration, hold and repeat, blur cancellation');
