import { withStorageContext } from '../storage-context';
import { BuiltinRuntime } from '../loader/runtime';
import type { Activation, LifecycleBridge } from '../loader/types';
import type { HostRequest } from '../../../packages/plugin-contracts/src';
import * as plugin from '../../plugins/tray-menu';

export function createTraySession(bridge: LifecycleBridge & {
  bootstrapTray(): Promise<Activation[]>;
  request(activation: Activation, request: HostRequest): Promise<unknown>;
}) {
  const runtime = new BuiltinRuntime(withStorageContext(bridge));
  let activation: Activation | undefined, mounted = false, disposed = false;
  let stopping: Promise<void> | undefined;
  const ready = (async () => {
    activation = (await bridge.bootstrapTray()).find(item => item.manifest.id === 'mono.tray-menu');
    if (!activation || disposed) return;
    mounted = true;
    await runtime.mount(activation, plugin);
    return disposed ? undefined : {service:runtime.context['mono.tray-menu'],component:runtime.context['mono.tray-menu.page'].component};
  })();
  return { ready, dispose() {
    if (stopping) return stopping;
    disposed = true;
    return stopping = (async () => {
      try { await ready; } catch { /* Failed activation still needs native cleanup. */ }
      if (activation && mounted) await runtime.unmount(activation.manifest.id);
      else if (activation) { await bridge.stop(activation.manifest.id, activation.instanceId); await bridge.stopped(activation.manifest.id, activation.instanceId); }
      await runtime.close();
    })();
  } };
}
