import { declaresHomeLayout } from '../../ui-slots/replacementAddress';
import type { PluginManifest } from '../../../../packages/plugin-contracts/src/index';

export function hasStandalonePluginPage(manifest: PluginManifest): boolean {
  if (manifest.languagePack) return false;
  const pages=manifest.modules.filter(module=>module.runtime==='isolated-web');
  if(pages.length!==1 || manifest.modules.some(module=>module.lyricsRenderer || module.lyricsBackground || module.desktopWallpaper))return false;
  const slots=pages[0].uiSlots;
  return !slots?.length || slots.some(slot =>
    declaresHomeLayout(slot) || (slot.slot === 'main.page' && slot.kind === 'keyed' && slot.view === 'page'));
}
