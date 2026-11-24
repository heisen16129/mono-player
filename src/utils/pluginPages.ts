import type { PluginManifest } from '../../packages/plugin-contracts/src';

export function hasStandalonePluginPage(manifest: PluginManifest): boolean {
  const pages=manifest.modules.filter(module=>module.runtime==='isolated-web');
  if(pages.length!==1 || manifest.modules.some(module=>module.lyricsRenderer || module.lyricsBackground || module.desktopWallpaper))return false;
  const slots=pages[0].uiSlots;
  return !slots?.length || !slots.every(slot=>slot.slot.startsWith('settings.'));
}
