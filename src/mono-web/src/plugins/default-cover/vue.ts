import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h, inject, provide, ref, type Component, type InjectionKey } from 'vue';
import type {} from './index';

const key: InjectionKey<Context['mono.default-cover']> = Symbol('mono.default-cover');
export function withDefaultCover(component: Component, ctx: Context, exposedMethods: readonly string[] = []) {
  const service = ctx['mono.default-cover'];
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots, expose }) {
    provide(key, service);
    const child = ref<Record<string, unknown> | null>(null);
    expose(Object.fromEntries(exposedMethods.map(method => [method, (...args: unknown[]) => {
      const action = child.value?.[method];
      return typeof action === 'function' ? action(...args) : null;
    }])));
    return () => h(component, { ...attrs, ref: child }, slots);
  } });
}
export function useDefaultCover() {
  const service = inject(key);
  if (!service) throw new Error('Default cover service is unavailable');
  return service.component;
}
