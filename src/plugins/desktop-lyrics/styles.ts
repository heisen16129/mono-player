import { defineComponent, h, inject, provide, shallowRef, type Component, type InjectionKey } from 'vue';

export interface DesktopStyle {
  value: string;
  label: string;
  width: number;
  height: number;
  component?: Component;
  bindings?: Readonly<Record<string, unknown>>;
}
export function createDesktopStyles() {
  const entries = shallowRef<DesktopStyle[]>([{ value: 'floating', label: '悬浮歌词', width: 880, height: 120 }]);
  return {
    entries,
    resolve: (id: string) => entries.value.find(entry => entry.value === id) ?? entries.value[0],
    register(styles: DesktopStyle[]) {
      if (styles.some(style => entries.value.some(entry => entry.value === style.value)) || new Set(styles.map(style => style.value)).size !== styles.length) throw new Error('Duplicate desktop lyrics style');
      entries.value = [...entries.value, ...styles];
      return () => { entries.value = entries.value.filter(entry => !styles.includes(entry)); };
    },
  };
}
export type DesktopStyles = ReturnType<typeof createDesktopStyles>;
const key: InjectionKey<DesktopStyles> = Symbol('mono.desktop-lyrics.styles');
export function useDesktopStyles() {
  const service = inject(key);
  if (!service) throw new Error('Desktop lyrics styles are unavailable');
  return service;
}
export function withDesktopStyles(component: Component, service: DesktopStyles) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provide(key, service);
    return () => h(component, attrs, slots);
  } });
}
