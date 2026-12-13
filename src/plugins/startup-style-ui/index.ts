import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { createStartupStyleAccess } from './access';
import { registerAppearanceTab } from '../appearance-ui/contribution';
import View from './StartupStyles.vue';

export const name = 'mono.startup-style-ui';
export const inject = ['mono.slots', 'mono.remote-client'];
export function apply(ctx: Context) {
  registerAppearanceTab(ctx, { id: 'startup', label: '启动样式', englishLabel: 'Startup styles', order: 10 },
    View, { access: createStartupStyleAccess(() => (ctx as RemoteContext).remote) });
}
