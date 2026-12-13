import type { RemoteClient } from '../../../packages/plugin-contracts/src/remote-client';

export interface LogEntry {
  sequence: number;
  at: number;
  level: string;
  source: string;
  text: string;
}
export interface Snapshot {
  enabled: boolean;
  writing: boolean;
  fileError: boolean;
  directory: string;
  epoch: string;
  cursor: number;
  reset: boolean;
  entries: LogEntry[];
}
const service = 'mono.log-host-service';

export function connectRuntimeLog(client: RemoteClient, onUpdate: (snapshot: Snapshot) => void, onError: (error: unknown) => void) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let disposed = false, busy = false, dirty = false;
  let cursor: { epoch: string; after: number } | undefined;
  const mounted = client.$mount({ namespace: service, methods: ['snapshot', 'setRecording', 'setFileWriting'], events: ['changed'] }, options);
  function publish(snapshot: Snapshot) {
    if (disposed) return;
    cursor = { epoch: snapshot.epoch, after: snapshot.cursor };
    onUpdate(snapshot);
  }
  function report(error: unknown) { if (!disposed) onError(error); }
  async function refresh() {
    dirty = true;
    if (disposed || busy) return;
    busy = true;
    try {
      const remote = await mounted;
      while (dirty && !disposed) {
        dirty = false;
        publish(await remote.snapshot<Snapshot>(cursor ?? {}, options));
      }
    } catch (error) { report(error); } finally { busy = false; }
  }
  const ready = mounted.then(async remote => {
    if (disposed) { await remote.$close(); return; }
    const subscription = await remote.$subscribe('changed', () => { void refresh(); }, options);
    void subscription.done.then(() => report(new Error('Runtime log connection closed')), report);
    if (!disposed) await refresh();
  });
  void ready.catch(report);
  function close() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    void client.$unmount(service).catch(() => {});
  }
  async function setRecording(enabled: boolean) {
    if (disposed) return;
    // Keep mutating and refreshing in one order; do not allow an old snapshot
    // to reappear after the recording state changes.
    await ready;
    if (disposed) return;
    const remote = await mounted;
    await remote.setRecording<Snapshot>({ enabled }, options);
    await refresh();
  }
  async function setFileWriting(enabled: boolean) {
    await ready;
    if (disposed) return;
    const remote = await mounted;
    await remote.setFileWriting<Snapshot>({ enabled }, options);
    await refresh();
  }
  return { close, setRecording, setFileWriting };
}
