/// <reference types="@songloft/plugin-sdk" />

interface FavoritePlaylist {
  id: number;
  type: string;
  name: string;
  labels?: string[];
  is_favorite?: boolean;
}

/**
 * Mono 的歌单编号由适配层映射，收藏歌单使用宿主标记识别，不依赖编号或名称。
 */
export function findFavoritesPlaylist<T extends FavoritePlaylist>(playlists: T[]): T | undefined {
  return playlists.find(playlist => playlist.is_favorite === true && playlist.type === 'normal');
}
