import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../../remote-client/service';
import type { PlaylistService } from './types';
import type { LibraryPlaylist } from '../../../../packages/plugin-contracts/src/library';
import { createSnapshotState } from '../../../plugin-host/state/snapshot';
import type {} from '../../library';
import * as contract from '../../../../packages/plugin-contracts/src/playlist-remote.json';

export async function registerPlaylistService(ctx: Context, actions: Pick<PlaylistService, 'openAdd' | 'menu'>) {
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: contract.serviceId,
    methods: ['play', 'playlists', 'playlistSummaries', 'playlist', 'createPlaylist', 'renamePlaylist', 'updatePlaylistCover', 'deletePlaylist', 'editPlaylistTracks'],
    events: ['playlistsChanged'],
  });
  let active = true;
  ctx.effect(() => async () => { active = false; await remote.$close(); });
  const run = async <T>(operation: () => Promise<T>): Promise<T> => {
    if (!active) throw new Error('Playlist service has stopped');
    const result = await operation();
    if (!active) throw new Error('Playlist service has stopped');
    return result;
  };
  const state = createSnapshotState<Awaited<ReturnType<PlaylistService['playlists']>>>([], () => run(() => remote.playlists({})));
  ctx.effect(() => () => state.dispose());
  ctx.provide('mono.playlist', {
    ...actions,
    state: state.controller,
    playlists: () => state.controller.refresh(),
    play: input => run(async () => { await remote.play(input, { timeoutMs: 30000 }); }),
    playlistSummaries: () => run(() => remote.playlistSummaries<LibraryPlaylist[]>({})),
    playlist: id => run(() => remote.playlist<LibraryPlaylist | null>({ id })),
    createPlaylist: (name, tracks, cover) => state.update(() => run(() => remote.createPlaylist({ name, tracks, cover: cover ?? null }))),
    renamePlaylist: (id, name) => state.update(() => run(() => remote.renamePlaylist({ id, name }))),
    updatePlaylistCover: (id, cover) => state.update(() => run(() => remote.updatePlaylistCover({ id, cover }))),
    deletePlaylist: id => state.update(() => run(() => remote.deletePlaylist({ id }))),
    editPlaylistTracks: (id, tracks, add) => state.update(() => run(() => remote.editPlaylistTracks({ id, tracks, add }))),
    async onChanged(listener) {
      if (!active) throw new Error('Playlist service has stopped');
      const subscription = await remote.$subscribe('playlistsChanged', () => { if (active) return listener(); });
      if (!active) { await subscription.close(); throw new Error('Playlist service has stopped'); }
      void subscription.done.catch(error => { if (active) console.warn('Playlist subscription failed', error); });
      return () => { void subscription.close().catch(() => {}); };
    },
  } satisfies PlaylistService);
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.playlist': PlaylistService }
}
