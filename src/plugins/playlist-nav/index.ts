import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import SidebarPlaylistCreateControl from './components/SidebarPlaylistCreateControl.vue';
import SidebarPlaylistNavList from './components/SidebarPlaylistNavList.vue';

export const name = 'mono.playlist-nav';
export const inject = ['mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlist-create', target => target.register({ kind: 'single', component: SidebarPlaylistCreateControl })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlists', target => target.register({ kind: 'single', component: SidebarPlaylistNavList })));
}
