import { onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from './index';
import type {} from '../playlist-context-menu';
import type {} from '../artists-ui';
import type { Track } from '../../types/music';

export function useTrackActions() {
  const ctx = usePluginContext();
  let active = true;
  onScopeDispose(() => { active = false; });
  return {
    openMenu(track: Track, x: number, y: number) {
      if (!active) return;
      ctx.get('mono.playlist-context-menu')?.close();
      ctx.get('mono.track-context-menu')?.open({ track, x, y });
    },
    openArtist(name: string) { if (active) ctx.get('mono.artists-ui')?.open(name); },
  };
}
