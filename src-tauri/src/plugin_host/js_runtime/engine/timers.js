(() => {
  const schedule = globalThis.__monoScheduleTimer;
  const cancel = globalThis.__monoCancelTimer;
  delete globalThis.__monoScheduleTimer;
  delete globalThis.__monoCancelTimer;

  let id = 0;
  const active = new Set();
  function createTimer(repeat, callback, delay, args) {
    if (typeof callback !== 'function') throw new TypeError('Timer callback must be a function');
    const timer = ++id;
    const duration = Math.max(1, Math.min(Number(delay) || 0, 2_147_483_647));
    active.add(timer);
    async function tick() {
      while (active.has(timer)) {
        if (!await schedule(timer, duration) || !active.has(timer)) break;
        if (!repeat) active.delete(timer);
        try { callback(...args); } catch { /* A callback failure does not stop the runtime. */ }
      }
    }
    void tick().catch(() => active.delete(timer));
    return timer;
  }
  function clear(timer) {
    active.delete(timer);
    cancel(timer);
  }
  globalThis.setTimeout = (callback, delay, ...args) => createTimer(false, callback, delay, args);
  globalThis.setInterval = (callback, delay, ...args) => createTimer(true, callback, delay, args);
  globalThis.clearTimeout = clear;
  globalThis.clearInterval = clear;
})();
