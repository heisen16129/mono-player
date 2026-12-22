import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import type { FavoriteService } from './types';
import { createSnapshotState } from '../../plugin-host/state/snapshot';
import type {} from '../library';
import * as contract from '../../../packages/plugin-contracts/src/favorite-remote.json';

export async function registerFavoriteService(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: contract.serviceId,
    methods: ['play', 'favorites', 'addFavorite', 'removeFavorite'],
    events: ['favoritesChanged'],
  });
  let active = true;
  ctx.effect(() => async () => { active = false; await remote.$close(); });
  const run = async <T>(operation: () => Promise<T>): Promise<T> => {
    if (!active) throw new Error('Favorite service has stopped');
    const result = await operation();
    if (!active) throw new Error('Favorite service has stopped');
    return result;
  };
  const state = createSnapshotState<Awaited<ReturnType<FavoriteService['favorites']>>>({ items: [], statistics: { count: 0, totalSeconds: 0 } }, () => run(() => remote.favorites({})));
  ctx.effect(() => () => state.dispose());
  ctx.provide('mono.favorite', {
    state: state.controller,
    favorites: () => state.controller.refresh(),
    play: input => run(async () => { await remote.play(input, { timeoutMs: 30000 }); }),
    addFavorite: track => state.update(() => run(() => remote.addFavorite({ track }))),
    removeFavorite: id => state.update(() => run(() => remote.removeFavorite({ id }))),
    async onChanged(listener) {
      if (!active) throw new Error('Favorite service has stopped');
      const subscription = await remote.$subscribe('favoritesChanged', () => { if (active) return listener(); });
      if (!active) { await subscription.close(); throw new Error('Favorite service has stopped'); }
      void subscription.done.catch(error => { if (active) console.warn('Favorite subscription failed', error); });
      return () => { void subscription.close().catch(() => {}); };
    },
  } satisfies FavoriteService);
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.favorite': FavoriteService }
}
