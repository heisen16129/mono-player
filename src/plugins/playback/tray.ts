import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type { TrayMenuService } from '../../../packages/plugin-contracts/src/tray';
import type { mountTrayPlayback } from './trayRemote';
import TrayPlaybackSection from './TrayPlaybackSection.vue';

export function createTrayPlaybackPlugin(slots: SlotRegistry, tray: TrayMenuService, controls: Awaited<ReturnType<typeof mountTrayPlayback>>): Plugin<void> {
  return { name: 'mono.playback', apply(ctx: Context) {
    ctx.effect(() => slots.whenDeclared('tray.menu.sections', target => target.register({
      kind: 'list', id: 'mono.playback', order: 10,
      component: TrayPlaybackSection, bindings: { tray, controls },
    })));
  } };
}
