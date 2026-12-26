import type { Context } from '@deepseek-ai/cordis';
import type {} from '../workspace-view';
import WorkspacePlayAction from './WorkspacePlayAction.vue';

export function registerWorkspacePlayback(ctx: Context, pageKey: string) {
  ctx.effect(() => ctx['mono.workspace-view'].slots.whenDeclared('workspace.hero.actions', target => target.register({
    kind: 'list', id: pageKey, order: 10, component: WorkspacePlayAction, bindings: { entryKey: pageKey },
  })));
}
