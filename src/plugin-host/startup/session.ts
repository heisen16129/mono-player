import { withStorageContext } from '../storage-context';
import { BuiltinRuntime } from '../loader/runtime';
import { type Activation, type LifecycleBridge } from '../loader/types';
import * as startupPlugin from '../../plugins/startup-ui/page';
import { startupState } from './state';

export function createStartupSession(bridge: LifecycleBridge & { bootstrap(): Promise<Activation[]> }) {
  const runtime = new BuiltinRuntime(withStorageContext(bridge));
  let activation: Activation | undefined;
  let disposed = false;
  let mounted = false;
  const state = runtime.context.plugin(ctx => { ctx.provide('mono.startup-state', startupState); });
  const ready = (async () => {
    const activations = await bridge.bootstrap();
    activation = activations.find(item => item.manifest.id === 'mono.startup-ui');
    await state;
    if (!activation) return undefined;
    if (disposed) return undefined;
    mounted = true;
    await runtime.mount(activation, startupPlugin);
    return disposed ? undefined : runtime.context['mono.startup-ui.page'].component;
  })();
  let stopping: Promise<void> | undefined;
  return {
    ready,
    dispose(): Promise<void> {
      if (stopping) return stopping;
      disposed = true;
      stopping = (async () => {
        try { await ready; } catch { /* Failed mount still releases its state provider. */ }
        try {
          if (activation && mounted) await runtime.unmount(activation.manifest.id);
          else if (activation) {
            await bridge.stop(activation.manifest.id, activation.instanceId);
            await bridge.stopped(activation.manifest.id, activation.instanceId);
          }
          await runtime.close();
        }
        finally { await state.dispose(); }
      })();
      return stopping;
    },
  };
}
