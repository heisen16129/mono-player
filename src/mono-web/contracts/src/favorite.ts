import type { FavoriteList, LibraryTrack } from './library';
import type { CollectionPlayback, FavoriteQueueSource } from './playback';

export interface FavoriteService {
  play(input: CollectionPlayback<FavoriteQueueSource>): Promise<void>;
  favorites(): Promise<FavoriteList>;
  addFavorite(track: LibraryTrack): Promise<FavoriteList>;
  removeFavorite(id: number): Promise<FavoriteList>;
  onChanged(listener: () => void | Promise<void>): Promise<() => void>;
}
