import { computed,onScopeDispose,shallowRef,watch,type Ref } from 'vue';
import type { FavoriteService } from '../types';
import type { Track } from '../../../types/music';
import type { FavoriteList } from '../types/favorite';
import { favoriteIdentity } from '../utils/favoriteIdentity';
import { getErrorMessage } from '../../../utils/error';

interface PlayerFavoriteActionsOptions {
  error: Ref<string | null>;
  favoriteService:Readonly<Ref<FavoriteService | undefined>>;
}

export function createPlayerFavoriteActions({ error,favoriteService }: PlayerFavoriteActionsOptions) {
  let active = true;
  onScopeDispose(() => { active = false; });
  const result = shallowRef<FavoriteList>({ items: [], statistics: { count: 0, totalSeconds: 0 } });
  watch(favoriteService, (service, _previous, cleanup) => {
    const sync = () => { result.value = service?.state.getSnapshot() ?? { items: [], statistics: { count: 0, totalSeconds: 0 } }; };
    if (service) cleanup(service.state.subscribe(sync)); sync();
  }, { immediate: true, flush: 'sync' });
  const favorites = computed(() => result.value.items);
  const favoriteStatistics = computed(() => result.value.statistics);
  let pending: Promise<unknown> = Promise.resolve();
  const byIdentity = computed(() => new Map(favorites.value.map(item => [item.identityKey, item])));
  const favoriteTracks = computed(() => favorites.value.map(item => item.track));
  const favoriteTrackIds = computed(() => favoriteTracks.value.map(track => track.id));

  function isFavorite(track: Track | null) {
    return Boolean(track && byIdentity.value.has(favoriteIdentity(track)));
  }

  function reloadFavorites() {
    const service = favoriteService.value;
    if (!active || !service) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || favoriteService.value !== service) return;
      await service.state.refresh();
    }).catch(err => {
      if (active && favoriteService.value === service) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }

  function updateFavorite(track: Track | null, desired?: boolean): Promise<boolean | undefined> {
    if (!track) return Promise.resolve(undefined);
    const service = favoriteService.value;
    if (!active || !service) return Promise.resolve(undefined);
    const operation = pending.then(async () => {
      if (!active || favoriteService.value !== service) return undefined;
      await service.state.refresh();
      if (!active || favoriteService.value !== service) return undefined;
      const existing = byIdentity.value.get(favoriteIdentity(track));
      const next = desired ?? !existing;
      if (next === Boolean(existing)) return next;
      if (next) await service.addFavorite(track); else await service.removeFavorite(existing!.id);
      if (!active || favoriteService.value !== service) return undefined;
      return next;
    }).catch(err => {
      if (active && favoriteService.value === service) error.value = getErrorMessage(err);
      return undefined;
    });
    pending = operation;
    return operation;
  }

  return {
    favoriteStatistics, favoriteTracks, favoriteTrackIds, isFavorite, reloadFavorites,
    toggleFavorite: (track: Track | null) => updateFavorite(track),
    addFavoriteTrack: (track: Track) => updateFavorite(track, true),
  };
}
