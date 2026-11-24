import { computed,onScopeDispose,shallowRef,type Ref } from 'vue';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import type { Track } from '../../types/music';
import type { FavoriteList } from '../../types/favorite';
import { favoriteIdentity } from '../../utils/favoriteIdentity';
import { getErrorMessage } from '../../utils/error';

interface PlayerFavoriteActionsOptions {
  error: Ref<string | null>;
  library:Readonly<Ref<CoreLibrary | undefined>>;
}

export function createPlayerFavoriteActions({ error,library }: PlayerFavoriteActionsOptions) {
  let active = true;
  onScopeDispose(() => { active = false; });
  const result = shallowRef<FavoriteList>({ items: [], statistics: { count: 0, totalSeconds: 0 } });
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
    const service = library.value;
    if (!active || !service) return Promise.resolve();
    const operation = pending.then(async () => {
      if (!active || library.value !== service) return;
      const saved = await service.favorites();
      if (active && library.value === service) result.value = saved;
    }).catch(err => {
      if (active && library.value === service) throw err;
    });
    pending = operation.catch(() => {});
    return operation;
  }

  function updateFavorite(track: Track | null, desired?: boolean): Promise<boolean | undefined> {
    if (!track) return Promise.resolve(undefined);
    const service = library.value;
    if (!active || !service) return Promise.resolve(undefined);
    const operation = pending.then(async () => {
      if (!active || library.value !== service) return undefined;
      const existing = byIdentity.value.get(favoriteIdentity(track));
      const next = desired ?? !existing;
      if (next === Boolean(existing)) return next;
      const saved = next ? await service.addFavorite(track) : await service.removeFavorite(existing!.id);
      if (!active || library.value !== service) return undefined;
      result.value = saved;
      return next;
    }).catch(err => {
      if (active && library.value === service) error.value = getErrorMessage(err);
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
