import { listenForMenuDismiss } from '../base-context-menu/dismiss';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../base-context-menu';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import Overlay from './Overlay.vue';
import {createMenu,type MenuService} from './model';
export const name='mono.playlist-context-menu';
export const inject=['mono.base-context-menu', 'mono.slots'];
export function apply(ctx:Context){const service=createMenu();ctx.provide(name,service);ctx.effect(()=>listenForMenuDismiss(()=>service.close()));ctx.effect(()=>()=>service.dispose());ctx.effect(()=>ctx['mono.slots'].whenDeclared('shell.overlay',slot=>slot.register({kind:'list',id:name,order:10,component:withPluginContext(Overlay,ctx),bindings:{service},children:{'playlist.menu.actions':{kind:'list'}}})));}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.playlist-context-menu':MenuService}}
