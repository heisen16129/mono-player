import type { CloseRequest } from '../../platform/window';
interface CloseHandler { priority: number; enabled(): boolean; handle(event: CloseRequest): void | Promise<void> }
export function createWindowCloseEvents(available: () => boolean,
  subscribe: (listener: (event: CloseRequest) => void | Promise<void>) => Promise<() => void>) {
  const handlers = new Set<CloseHandler>();
  let stop: (() => void) | undefined, pending: Promise<() => void> | undefined, revision = 0;
  function start() {
    if (!available() || !handlers.size || stop || pending) return;
    const epoch = ++revision;
    const task = subscribe(event => {
      if (epoch !== revision) return;
      const handler = [...handlers].filter(item => item.enabled()).sort((a, b) => b.priority - a.priority)[0];
      return handler?.handle(event);
    });
    pending = task;
    void task.then(release => {
      if (epoch !== revision || !handlers.size) release(); else stop = release;
    }).catch(error => { if (epoch === revision) console.warn('Window close listener is unavailable', error); }).finally(() => {
      if (pending === task) pending = undefined;
      if (epoch !== revision) start();
    });
  }
  return { register(handler: CloseHandler) {
    handlers.add(handler); start();
    return () => {
      handlers.delete(handler);
      if (!handlers.size) { revision++; stop?.(); stop = undefined; }
    };
  } };
}
