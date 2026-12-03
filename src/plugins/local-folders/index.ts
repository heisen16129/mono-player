import { openPluginPage } from '../navigation/open';
import type {} from '../ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import LocalFolders from './LocalFolders.vue';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
export const name = 'mono.local-folders';
export const inject = ['mono.slots', 'mono.folder-cover'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.folders', target => target.register({ kind: 'single', component: withPluginContext(withArtwork(LocalFolders, ctx), ctx), children: { 'library.folder-actions': { kind: 'list' } }, bindings: { onOpenFolder: (path: string) => openPluginPage(ctx, { isLibraryPanelMode: true, activeFolderPath: path }) } })));
}
