import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import { registerOnlinePlaybackLyrics } from './playback';
import type { TrackUpdate } from '../../types/trackUpdate';
import type { Track, TrackLyrics } from '../../types/music';
import FormatAction from './FormatAction.vue';
import { selectedLyricFormatByTrack } from './formatSelection';
import { registerPrioritySettings } from './priority';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../source-search-ui';
import Runtime from './Runtime.vue';
import { createSearchRequests } from './searchRequests';
import SettingsActions from './SettingsActions.vue';
import SearchAction from './SearchAction.vue';
export const name = 'mono.lyrics-search';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  await registerPrioritySettings(ctx);
  const search = createSearchRequests();
  ctx.effect(() => () => search.dispose());
  const results = registerOnlinePlaybackLyrics(ctx);
  ctx.provide('mono.lyrics-search', { search, subscribeUpdates: results.subscribeUpdates,
    associate(track: Track, lyrics: TrackLyrics | null, artwork: string | null) { results.write(track, { associatedLyrics: lyrics, associatedArtwork: artwork }); },
  });
  ctx.effect(() => () => { selectedLyricFormatByTrack.value = new Map(); });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: name + '.format', order: 31, component: withPluginContext(FormatAction, ctx),
    children: { 'lyrics.format.actions': { kind: 'list' }, 'lyrics.format.footer': { kind: 'list' } },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: name, order: 5, component: withPluginContext(SearchAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.runtime', slot => slot.register({
    kind:'list',id:name,order:25,component:withPluginContext(Runtime,ctx),
  })));
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('lyrics.menu.actions',slot=>slot.register({kind:'list',id:name,order:30,component:withPluginContext(SettingsActions,ctx)})));

}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.lyrics-search': { search: ReturnType<typeof createSearchRequests>; subscribeUpdates(listener: (update: TrackUpdate) => void): () => void; associate(track: Track, lyrics: TrackLyrics | null, artwork: string | null): void } }
}
