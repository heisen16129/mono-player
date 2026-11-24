import { withPluginContext } from '../remote-client/vue';
import type {} from '../library-content-layout';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import FolderHeader from './FolderHeader.vue';
import View from './AppLibraryHomePageOutlet.vue';
import NavigationEntry from './NavigationEntry.vue';
import type {} from '../ui-slots';

export const name = 'mono.library-home';
export const inject = ['mono.library-content-layout', 'mono.library','mono.slots'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.folder-header', target => target.register({ kind: 'single', component: withArtwork(FolderHeader, ctx) })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target => target.register({ kind: 'list', id: name, order: 10, component: LibraryHeaderAction })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 10, component: NavigationEntry })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.library-home', component: withPluginContext(withArtwork(View, ctx), ctx),
    children: { 'library.navigation': { kind: 'single' }, 'library.content': { kind: 'single' }, 'library.albums': { kind: 'single' } },
  })));
}
