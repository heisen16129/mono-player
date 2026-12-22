import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { mountWallpaperLibrary } from './services/wallpaperLibrary';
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
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  await mountWallpaperLibrary((ctx as RemoteContext).remote);
registerSettingsTab(ctx, { id: 'interface', label: '界面', englishLabel: 'Interface', order: 20 }, withBaseDialog(withPluginContext(withArtwork(withBackgroundMedia(Panel, createBackgroundMedia(ctx)), ctx), ctx), ctx), ctx['mono.storage-files']);
}
