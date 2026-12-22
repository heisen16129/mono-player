import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { displayPath, normalizePath } from '../../utils/path';
import type {} from '../navigation';
import type {} from '../library';
import type {} from '../ui-slots';
import LocalFolders from './LocalFolders.vue';
import { withPluginContext } from '../remote-client/vue';

const FOLDER_PAGE = 'page.folder';
export const name = 'mono.local-folders';
export const inject = clientInject(monoClientPackage);

export function apply(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  ctx.effect(() => ctx['mono.pages'].register({
    key: FOLDER_PAGE,
    async prepareNavigation({ path }) {
      if (typeof path !== 'string' || !path.trim()) return;
      const key = normalizePath(displayPath(path));
      const directories = await ctx['mono.library'].directories();
      const registered = directories.find(candidate => normalizePath(displayPath(candidate)) === key);
      if (registered) return { kind: 'view', state: { activeFolderPath: registered, isLibraryPanelMode: true } };
    },
    resolve: (_context, props) => ({ key: FOLDER_PAGE, props }),
  }));
  ctx.provide('mono.local-folders.page', { open: (path: string) => navigation.open(FOLDER_PAGE, { path }) });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.folders', target => target.register({
    kind: 'single',
    component: withPluginContext(LocalFolders, ctx),
    children: { 'library.folder-actions': { kind: 'list' } },
    bindings: { onOpenFolder: (path: string) => navigation.open(FOLDER_PAGE, { path }) },
  })));
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.local-folders.page': { open(path: string): void };
  }
}
