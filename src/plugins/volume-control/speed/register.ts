import { registerPluginStyles } from '../../../plugin-host/ui/styles';
import pluginStyle0 from './styles/lyrics-popover.css?inline';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-slots';
import type {} from '../../playback';
import Action from './Action.vue';
export function registerSpeedControl(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 23 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: 'mono.volume-control.speed', order: 50, component: Action,
    bindings: { playback: ctx['mono.playback'] },
  })));
}
