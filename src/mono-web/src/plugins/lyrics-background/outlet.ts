import { defineComponent, h, inject, type Component, type InjectionKey } from 'vue';

export const lyricsHostBackgroundSlot = 'lyrics.background.host';
export const lyricsHostBackgroundOutletKey: InjectionKey<Component> = Symbol(lyricsHostBackgroundSlot);

export const LyricsHostBackgroundOutlet = defineComponent({
  inheritAttrs: false,
  setup(_, { attrs }) {
    const Outlet = inject(lyricsHostBackgroundOutletKey);
    return () => Outlet ? h(Outlet, { name: lyricsHostBackgroundSlot, slotProps: attrs }) : null;
  },
});
