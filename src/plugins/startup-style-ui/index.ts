import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { createStartupStyleAccess } from './access';
import { registerAppearanceTab } from '../appearance-ui/contribution';
import { createStartupViews } from '../../plugin-host/startup/views';
import View from './StartupStyles.vue';

export const name = 'mono.startup-style-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const access = createStartupStyleAccess(() => (ctx as RemoteContext).remote);
  ctx.provide('mono.startup.views', createStartupViews(access.list));
  registerAppearanceTab(ctx, { id: 'startup', label: '启动样式', englishLabel: 'Startup styles', order: 10 },
    View, { access });
  const openTab = () => ctx['mono.navigation'].open('page.ui-theme', { tab: 'startup' });
  ctx.provide(name, { openTab });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.startup-style-ui': { openTab(): void } }
}
