import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import { withBaseDialog } from '../base-dialog/vue';
import type {} from '../storage-files';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';
import { withDefaultCover } from '../default-cover/vue';
import type { Context } from '@deepseek-ai/cordis';
import { registerSettingsTab } from '../ui-settings/registerTab';
import { createSettingsTabs } from '../ui-settings/model';
import { lyricsAnimationSectionsSlot, lyricsBackgroundCardSlots, lyricsBackgroundSectionSlots, lyricsFontSlots, lyricsStyleTabSlot, registerLyricsStyleTab } from './registerStyleTab';
import { createPackageSlotCatalog } from '../content/packageSlotCatalog';
import { externalPageCatalogHost } from '../content/external-pages/platform';
import PackageSlotView from '../content/PackageSlotView.vue';
import Panel from './LyricsSettingsPanel.vue';
import Animation from './components/LyricsAnimationSettings.vue';
import Background from './components/LyricsBackgroundSettings.vue';
import Font from './components/LyricsFontSettings.vue';
import Global from './components/LyricsGlobalSettings.vue';

export const name = 'mono.settings-lyrics-ui';
export const inject = ['mono.remote-client', 'mono.ui-settings', 'mono.slots', 'mono.base.dialog', 'mono.default-cover', 'mono.storage-files'];
export async function apply(ctx: Context) {
  await (ctx as RemoteContext).remote.$mount({namespace: 'mono.settings-host-service', methods:['read','update']});
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.wallpaper-engine-host-service', methods: ['listWallpaperEngineProjects'] });
  const tabs = createSettingsTabs();
  ctx.provide('mono.lyrics-style-tabs', tabs);
  ctx.effect(() => () => tabs.dispose());
  ctx.effect(() => createPackageSlotCatalog(ctx['mono.slots'], externalPageCatalogHost(ctx), withPluginContext(PackageSlotView, ctx),
    { name: lyricsStyleTabSlot, tabs }));
  registerSettingsTab(ctx, { id: 'lyrics', label: '歌词', englishLabel: 'Lyrics', order: 40 }, withDefaultCover(withBaseDialog(withPluginContext(withArtwork(withBackgroundMedia(Panel, createBackgroundMedia(ctx)), ctx), ctx), ctx), ctx), ctx['mono.storage-files'], { [lyricsStyleTabSlot]: { kind: 'keyed' }, 'settings.lyrics.priorities': { kind: 'list' } });
  registerLyricsStyleTab(ctx, { id: 'animation', label: '歌词动画', englishLabel: 'Animation', order: 10 }, Animation,
    { [lyricsAnimationSectionsSlot]: { kind: 'list' } });
  registerLyricsStyleTab(ctx, { id: 'background', label: '背景', englishLabel: 'Background', order: 20 }, Background, {
    'settings.lyrics.cover-search': { kind: 'single' },
    ...Object.fromEntries([...Object.values(lyricsBackgroundSectionSlots), ...lyricsBackgroundCardSlots].map(slot => [slot, { kind: 'list' as const }])),
  });
  registerLyricsStyleTab(ctx, { id: 'font', label: '字体', englishLabel: 'Font', order: 30 }, withPluginContext(Font, ctx),
    Object.fromEntries(Object.values(lyricsFontSlots).map(slot => [slot, { kind: 'list' as const }])));
  registerLyricsStyleTab(ctx, { id: 'global', label: '全局', englishLabel: 'Global', order: 50 }, Global, { 'settings.lyrics.actions': { kind: 'list' } });
}
