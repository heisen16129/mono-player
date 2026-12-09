import { inject, shallowRef, type InjectionKey } from 'vue';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
export interface AudioEffects { highpass:number;lowpass:number;drive:number;crush:number;wow:number;noise:number;width:number;space:number;punch:number }
export interface EqualizerSettings { enabled: boolean; gains: number[]; effects: AudioEffects; mode?: string | null }

export function createEqualizerClient(remote: RemoteNamespace<'read' | 'update' | 'activate' | 'suspend'>) {
  let active = true;
  const snapshot = shallowRef<EqualizerSettings>();
  let queue: Promise<unknown> = Promise.resolve();
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }
  function call(method: 'read' | 'update' | 'activate', params: unknown = {}) {
    return enqueue(async () => {
      if (!active) throw new Error('Audio effects plugin stopped');
      const value = await remote[method]<EqualizerSettings>(params);
      if (active) snapshot.value = value;
      return value;
    });
  }
  return {
    snapshot,
    readEqualizer: () => call('read'),
    saveEqualizer: (settings: EqualizerSettings) => call('update', settings),
    activate: () => call('activate'),
    stop: () => { active = false; },
  };
}
export const equalizerKey: InjectionKey<ReturnType<typeof createEqualizerClient>> = Symbol('audio-effects');
export function useEqualizer() {
  const client = inject(equalizerKey);
  if (!client) throw new Error('Audio effects plugin unavailable');
  return client;
}
