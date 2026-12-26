import { defineComponent, h, inject, type Component, type InjectionKey } from 'vue';

export const playerControlsSlot = 'player.controls';
export const playerControlsOutletKey: InjectionKey<Component> = Symbol(playerControlsSlot);

// Each surface mounts its own view; neither needs the other surface to exist.
export const PlaybackControlsOutlet = defineComponent({
  name: 'PlaybackControlsOutlet',
  inheritAttrs: false,
  setup(_, { attrs }) {
    const Outlet = inject(playerControlsOutletKey);
    return () => Outlet ? h(Outlet, { name: playerControlsSlot, slotProps: attrs }) : null;
  },
});
