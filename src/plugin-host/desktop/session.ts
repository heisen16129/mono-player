import { withStorageContext } from '../storage-context';
import type {HostRequest} from '../../../packages/plugin-contracts/src';
import { BuiltinRuntime } from '../loader/runtime';
import { type Activation, type LifecycleBridge } from '../loader/types';
import { createRemoteDesktopLyricsPlugin } from '../../plugins/desktop-lyrics/remote';

export function createDesktopSession(bridge: LifecycleBridge & {
  bootstrapDesktop(): Promise<Activation[]>;
  request(activation:Activation,request:HostRequest):Promise<unknown>;
}) {
  const runtime = new BuiltinRuntime(withStorageContext(bridge));
  let activation: Activation | undefined;
  let mounted = false;
  let disposed = false;
  let stopping: Promise<void> | undefined;
  const ready = (async () => {
    activation = (await bridge.bootstrapDesktop()).find(item => item.manifest.id === 'mono.desktop-lyrics');
    if (!activation) throw new Error('Desktop lyrics activation was not returned by host bootstrap');
    if (disposed) return undefined;
    mounted = true;
    await runtime.mount(activation,createRemoteDesktopLyricsPlugin());
    return disposed ? undefined : {
      component: runtime.context['mono.desktop-lyrics.page'].component,
      parser: runtime.context['mono.lyrics.parser'],
      window:runtime.context['mono.desktop-lyrics.window'],
      controls:runtime.context['mono.desktop-lyrics.controls'],
      presentation:runtime.context['mono.desktop-lyrics.presentation'],
    };
  })();
  return {
    ready,
    dispose() {
      if (stopping) return stopping;
      disposed = true;
      stopping = (async () => {
        try { await ready; } catch { /* Failed mounts still withdraw native authorization. */ }
        if (activation && mounted) await runtime.unmount(activation.manifest.id);
        else if (activation) {
          await bridge.stop(activation.manifest.id, activation.instanceId);
          await bridge.stopped(activation.manifest.id, activation.instanceId);
        }
        await runtime.close();
      })();
      return stopping;
    },
  };
}
