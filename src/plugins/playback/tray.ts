import type { Context, Plugin } from '@deepseek-ai/cordis';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type { TrayMenuService } from '../../../packages/plugin-contracts/src/tray';
import { mountTrayPlayback } from './trayRemote';
import { withPlaybackMode } from './modeContext';
import TrayPlaybackSection from './TrayPlaybackSection.vue';

export function createTrayPlaybackPlugin(slots: SlotRegistry, tray: TrayMenuService): Plugin<void> {
  return { name: 'mono.playback', inject: ['mono.remote-client'], async apply(ctx: Context) {
    const { mode, controls } = await mountTrayPlayback(ctx);
    ctx.effect(() => slots.whenDeclared('tray.menu.sections', target => target.register({
      kind: 'list', id: 'mono.playback', order: 10,
      component: withPlaybackMode(TrayPlaybackSection, mode), bindings: { tray, controls },
    })));
  } };
}
