import { declaresHomeLayout } from '../../ui-slots/replacementAddress';
import type { PluginManifest } from '../../../../packages/plugin-contracts/src/index';

export const PLUGIN_CARD_ACTIONS_SLOT = 'plugins.card-actions';

export function usesRuntimePageDialog(manifest: PluginManifest) {
  return manifest.modules.some(module => module.runtime === 'node' &&
    module.requires?.some(requirement => requirement.serviceId === 'mono.page-dialog-host-service'));
}

export function standalonePluginPage(manifest: PluginManifest) {
  if (manifest.languagePack) return undefined;
  const pages=manifest.modules.filter(module=>module.runtime==='isolated-web');
  if (pages.length !== 1 || manifest.modules.some(module => module.lyricsRenderer || module.lyricsBackground || module.desktopWallpaper)) return undefined;
  const slots=pages[0].uiSlots;
  if (!slots?.length && usesRuntimePageDialog(manifest)) return undefined;
  return !slots?.length || slots.some(slot =>
    declaresHomeLayout(slot) || (slot.slot === 'main.page' && slot.kind === 'keyed' && slot.view === 'page')) ? pages[0] : undefined;
}

export function hasStandalonePluginPage(manifest: PluginManifest): boolean {
  return Boolean(standalonePluginPage(manifest));
}
