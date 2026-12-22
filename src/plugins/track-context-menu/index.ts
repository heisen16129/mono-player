import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import TableMenu from './TableMenu.vue';
import type {} from '../track-table';
import { listenForMenuDismiss } from '../base-context-menu/dismiss';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../base-context-menu';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import Overlay from './Overlay.vue';
import {createMenu,type MenuService} from './model';
export const name='mono.track-context-menu';
export const inject=clientInject(monoClientPackage);
export function apply(ctx: Context) {
  ctx.inject(['mono.track-table'],child=>child.effect(()=>child['mono.track-table'].slots.whenDeclared('track-table.context-menu',slot=>slot.register({kind:'chain',priority:-100,component:withPluginContext(TableMenu,child),select:props=>(props.request as import('../track-table/types/contextMenu').TableMenuRequest)?.context==='tracks'?{}:null}))));
  const service = createMenu();
  ctx.provide(name, service);
  ctx.effect(() => listenForMenuDismiss(() => service.close()));
  ctx.effect(() => () => service.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({
    kind: 'list', id: name, order: 10, component: withPluginContext(Overlay, ctx),
    bindings: { service },
    children: { 'track.menu.actions': { kind: 'list' } },
  })));

}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.track-context-menu':MenuService}}
