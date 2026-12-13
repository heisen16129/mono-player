export type ConsoleLevel = 'debug' | 'info' | 'warn' | 'error';
export interface ConsoleLine { level: ConsoleLevel; text: string }
type Send = (entries: ConsoleLine[]) => Promise<{ enabled: boolean }>;
const pending: ConsoleLine[] = [];
const maxPending = 128;
const maxBatch = 24;
const encoder = new TextEncoder();
let timer: ReturnType<typeof setTimeout> | undefined;
let sender: Send | undefined;
let inFlight = false;
let recording = true;
let uninstall: (() => void) | undefined;
let retryMs = 500;

function schedule(delay = 150) {
  if (!sender || !pending.length || timer !== undefined || inFlight) return;
  timer = setTimeout(() => {
    timer = undefined;
    void flush();
  }, delay);
}
async function flush() {
  const send = sender;
  if (!send || inFlight || !recording || !pending.length) return;
  inFlight = true;
  const batch = pending.splice(0, maxBatch);
  let delay = 150;
  try {
    const result = await send(batch);
    if (sender === send && !result.enabled) setFrontendRecording(false);
    retryMs = 500;
  } catch {
    // Logging failures must not create more console logs.
    if (sender === send && recording) {
      pending.unshift(...batch);
      if (pending.length > maxPending) pending.splice(0, pending.length - maxPending);
      delay = retryMs;
      retryMs = Math.min(15_000, retryMs * 2);
    }
  } finally { inFlight = false; schedule(delay); }
}
function enqueue(level: ConsoleLevel, text: string) {
  if (!recording || encoder.encode(text).byteLength > 8192) return;
  if (pending.length >= maxPending) pending.shift();
  pending.push({ level, text });
  schedule();
}
function format(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message;
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return String(value);
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_key, item: unknown) => {
      if (item instanceof Error) return item.stack || item.message;
      if (typeof item === 'bigint') return String(item);
      if (item && typeof item === 'object') {
        if (seen.has(item)) return '[Circular]';
        seen.add(item);
      }
      return item;
    });
  } catch { return '[Unserializable]'; }
}

export function installFrontendCapture() {
  if (uninstall) return;
  let guarded = false;
  const restore = ([
    ['debug', 'debug'], ['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'error'],
  ] as const).map(([method, level]) => {
    const original = console[method];
    const capture = (...args: unknown[]) => {
      original.apply(console, args);
      if (guarded || !recording) return;
      guarded = true;
      try { enqueue(level, args.map(format).join(' ')); } catch { /* never change console behavior */ }
      finally { guarded = false; }
    };
    console[method] = capture;
    return () => { if (console[method] === capture) console[method] = original; };
  });
  const uncaught = (event: ErrorEvent) => enqueue('error', event.error === undefined || event.error === null
    ? event.message : format(event.error));
  const rejected = (event: PromiseRejectionEvent) => enqueue('error', format(event.reason));
  window.addEventListener('error', uncaught);
  window.addEventListener('unhandledrejection', rejected);
  uninstall = () => {
    restore.forEach(fn => fn());
    window.removeEventListener('error', uncaught);
    window.removeEventListener('unhandledrejection', rejected);
    uninstall = undefined;
  };
}
export function setFrontendRecording(enabled: boolean) {
  recording = enabled;
  if (!enabled) {
    pending.length = 0;
    clearTimeout(timer);
    timer = undefined;
  }
}
export function useFrontendLogSender(send: Send) {
  sender = send;
  installFrontendCapture();
  schedule();
  return () => {
    if (sender !== send) return;
    sender = undefined;
    clearTimeout(timer);
    timer = undefined;
    pending.length = 0;
    uninstall?.();
  };
}
