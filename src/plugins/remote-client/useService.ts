import { onScopeDispose, shallowRef } from 'vue';
import { usePluginContext } from './vue';
import type { Context } from '@deepseek-ai/cordis';

export function usePluginService<K extends keyof Context & string>(name: K) {
  const ctx = usePluginContext(), service = shallowRef<Context[K] | undefined>(ctx.get(name));
  const stop = ctx.on('internal/service', () => { service.value = ctx.get(name); });
  onScopeDispose(stop);
  return service;
}
