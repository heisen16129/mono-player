import type { Context } from '@deepseek-ai/cordis';
import FolderCover from './components/FolderCover.vue';
export const name = 'mono.folder-cover';
export function apply(ctx: Context) { ctx.provide(name, { component: FolderCover }); }
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.folder-cover': { component: typeof FolderCover } }
}
