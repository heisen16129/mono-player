import { onScopeDispose, watch } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../lyrics-wallpaper';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';

let owner: object | undefined;
export function useLyricsWallpaper(presentation: () => LyricsPresentation) {
  const ctx = usePluginContext(), identity = {};
  owner = identity;
  let active = true, provider = ctx.get('mono.lyrics-wallpaper.state'), stop: (() => void) | undefined;
  const sync = () => {
    if (!active) return;
    const service = presentation();
    if (ctx.get('mono.lyrics-page-ui.presentation') !== service) return;
    const enabled = provider?.getSnapshot() ?? false;
    document.body.classList.toggle('mono-wallpaper-mode', enabled);
    if (enabled && !service.getSnapshot().isLyricsOpen) service.toggle();
  };
  const bind = () => {
    const next = ctx.get('mono.lyrics-wallpaper.state');
    if (provider === next && stop) return;
    stop?.(); provider = next; stop = next?.subscribe(sync); sync();
  };
  const stopServices = ctx.on('internal/service', bind);
  const stopPresentation = watch(presentation, sync, { flush: 'sync' });
  bind();
  onScopeDispose(() => {
    active = false; stop?.(); stopServices(); stopPresentation();
    if (owner === identity) { owner = undefined; document.body.classList.remove('mono-wallpaper-mode'); }
  });
}
