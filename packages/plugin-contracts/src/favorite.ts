import type { FavoriteList, LibraryTrack } from './library';

export interface FavoriteService {
  favorites(): Promise<FavoriteList>;
  addFavorite(track: LibraryTrack): Promise<FavoriteList>;
  removeFavorite(id: number): Promise<FavoriteList>;
  onChanged(listener: () => void | Promise<void>): Promise<() => void>;
}
