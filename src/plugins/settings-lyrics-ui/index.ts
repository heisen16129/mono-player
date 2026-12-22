import { provideLyricsStyleDialog } from './dialogService';
import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { mountWallpaperLibrary } from '../settings-interface-ui/services/wallpaperLibrary';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import { withBaseDialog } from '../base-dialog/vue';
import { withFileStorage } from '../storage-files/vue';
import { defineComponent, h, ref, type Component } from 'vue';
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
import AccountAction from './components/LyricsStyleAccountAction.vue';
import LyricsStyleDialog from './components/LyricsStyleDialog.vue';
import Animation from './components/LyricsAnimationSettings.vue';
import Background from './components/LyricsBackgroundSettings.vue';
import Font from './components/LyricsFontSettings.vue';

export const name = 'mono.settings-lyrics-ui';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  await (ctx as RemoteContext).remote.$mount({namespace: 'mono.settings-host-service', methods:['read','update']});
  await mountWallpaperLibrary((ctx as RemoteContext).remote);
  const isStyleOpen = ref(false);
  const openLyricsStyle = () => { isStyleOpen.value = true; };
  provideLyricsStyleDialog(ctx, isStyleOpen);
  const media = createBackgroundMedia(ctx);
  const withLyricsContext = (view: Component) =>
    withDefaultCover(withBaseDialog(withPluginContext(withArtwork(withBackgroundMedia(view, media), ctx), ctx), ctx), ctx);
  const SettingsPanel = defineComponent({
    setup: () => () => h(Panel, { openLyricsStyle }),
  });
  const StyleOverlay = defineComponent({
    setup: () => () => isStyleOpen.value ? h(LyricsStyleDialog, { onClose: () => { isStyleOpen.value = false; } }) : null,
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-actions', target => target.register({
    kind: 'list', id: name + '.account', order: -10, component: AccountAction,
    bindings: { openLyricsStyle, isStyleOpen },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.settings-overlays', target => target.register({
    kind: 'list', id: name + '.style', order: 20,
    component: withFileStorage(withLyricsContext(StyleOverlay), ctx['mono.storage-files']),
    children: { [lyricsStyleTabSlot]: { kind: 'keyed' } },
  })));
  const tabs = createSettingsTabs();
  ctx.provide('mono.lyrics-style-tabs', tabs);
  ctx.effect(() => () => tabs.dispose());
  ctx.effect(() => createPackageSlotCatalog(ctx['mono.slots'], externalPageCatalogHost(ctx), withPluginContext(PackageSlotView, ctx),
    { name: lyricsStyleTabSlot, tabs }));
  registerSettingsTab(ctx, { id: 'lyrics', label: '歌词', englishLabel: 'Lyrics', order: 40 }, withLyricsContext(SettingsPanel), ctx['mono.storage-files'], { 'settings.lyrics.priorities': { kind: 'list' } });
  registerLyricsStyleTab(ctx, { id: 'animation', label: '歌词动画', englishLabel: 'Animation', order: 10 }, Animation,
    { [lyricsAnimationSectionsSlot]: { kind: 'list' } });
  registerLyricsStyleTab(ctx, { id: 'background', label: '背景', englishLabel: 'Background', order: 20 }, Background, {
    'settings.lyrics.cover-search': { kind: 'single' },
    ...Object.fromEntries([...Object.values(lyricsBackgroundSectionSlots), ...lyricsBackgroundCardSlots].map(slot => [slot, { kind: 'list' as const }])),
  });
  registerLyricsStyleTab(ctx, { id: 'font', label: '字体', englishLabel: 'Font', order: 30 }, withPluginContext(Font, ctx),
    Object.fromEntries(Object.values(lyricsFontSlots).map(slot => [slot, { kind: 'list' as const }])));
}
