import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/lyrics-popover.css?inline';
import { registerOutputFallback } from './fallback';
import { registerSpeedControl } from './speed/register';
import { registerOutputSettings } from './outputSettings';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import Action from './Action.vue';
export const name = 'mono.volume-control';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  registerSpeedControl(ctx);
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: 'mono.playback-host-service',
    methods: ['readState'],
    events: ['state'],
  });
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 24 }]);
  const output = await registerOutputSettings(ctx);
  registerOutputFallback(ctx, output);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.secondary-actions', slot => slot.register({
    kind: 'list', id: name, order: 60, component: Action, bindings: { remote, output },
  })));
}
