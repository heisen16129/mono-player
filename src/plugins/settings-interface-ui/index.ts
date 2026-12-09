import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withBaseDialog } from '../base-dialog/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import Panel from './InterfaceSettingsPanel.vue';
import type {} from '../storage-files';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';

export const name = 'mono.settings-interface-ui';
export const inject = ['mono.ui-settings', 'mono.slots', 'mono.storage-files', 'mono.remote-client', 'mono.base.dialog'];
export async function apply(ctx: Context) {
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.wallpaper-engine-host-service', methods: ["listWallpaperEngineProjects"] });
registerSettingsTab(ctx, { id: 'interface', label: '界面', englishLabel: 'Interface', order: 20 }, withBaseDialog(withPluginContext(withArtwork(withBackgroundMedia(Panel, createBackgroundMedia(ctx)), ctx), ctx), ctx), ctx['mono.storage-files']);
}
