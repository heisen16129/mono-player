import { defineComponent, h, inject, provide, type Component, type InjectionKey } from 'vue';
import type { PlaybackModeController } from './mode';
const key: InjectionKey<PlaybackModeController> = Symbol('mono.playback.mode');
export function withPlaybackMode(component: Component, mode: PlaybackModeController) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provide(key, mode); return () => h(component, attrs, slots);
  } });
}
export function usePlaybackModeController() {
  const service = inject(key);
  if (!service) throw new Error('Playback mode service is unavailable');
  return service;
}
