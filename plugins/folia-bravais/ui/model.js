export const views = { home: '本地', albums: '专辑', artists: '艺人', all: '全部歌曲', latest: '最近添加', recent: '最近播放' };
const lists = { all: 'list', latest: 'latest', recent: 'recent' };
export function trackCard(track) {
  return { kind: 'track', id: track.id, title: track.title || '未命名歌曲',
    subtitle: Array.isArray(track.artist) ? track.artist.join(' / ') : (track.artist || ''), raw: track, artwork: track.associatedArtwork || track.artwork,
    artId: track.id, coverVersion: track.coverVersion };
}
const group = (kind, key, title, count, cover) => ({
  kind, key, title, subtitle: kind === 'folder' ? '本地文件夹' : kind === 'artist' ? '艺人' : '专辑', count,
  artwork: cover?.artwork, artId: cover?.id, coverVersion: cover?.coverVersion,
});
export function collectionCards(stats) {
  const folders = (stats.folders || []).map(folder => group('folder', folder.path, folder.title, folder.count,
    folder.covers?.find(cover => cover.artwork)));
  const albums = (stats.albums || []).map(album => group('album', album.name, album.name, album.count, album.cover));
  const artists = (stats.artists || []).map(artist => {
    const cover = (stats.albums || []).find(album => album.artist === artist.name)?.cover;
    return group('artist', artist.unknown ? null : artist.name, artist.name, artist.count, cover);
  });
  folders.forEach((card, index) => { card.covers = stats.folders[index].covers?.filter(cover => cover.artwork); });
  const pool = [...(stats.albums || []).map(album => album.cover), ...folders.flatMap(card => card.covers || [])].filter(cover => cover?.artwork);
  const covers = [...new Map(pool.map(cover => [cover.artwork, cover])).values()].slice(0, 32);
  const art = folders.find(folder => folder.artwork) || albums.find(album => album.artwork);
  return { albums, artists, home: [{ kind: 'all', title: '全部歌曲', subtitle: '本地曲库', count: stats.tracks?.count ?? stats.folderTrackCount,
    artwork: art?.artwork, artId: art?.artId, coverVersion: art?.coverVersion, covers }, ...folders] };
}
export function requestForPage(page) {
  if (page.kind === 'folder') return ['listFolderTracks', { path: page.key, query: '' }];
  if (page.kind === 'artist') return ['listArtistTracks', { name: page.key, query: '' }];
  if (page.kind === 'album') return ['listAlbumTracks', { name: page.key, query: '' }];
  return Object.hasOwn(lists, page.kind) ? [lists[page.kind], {}] : null;
}
export function queueTrack({ raw }) {
  if (!raw?.path) return null;
  const { id, path, title, artist, album, duration, lyrics, artwork, sourceId, sourceName, sourceProviderId, sourceRaw } = raw;
  return { id, path, title, artist, album, duration, lyrics, artwork, sourceId, sourceName, sourceProviderId, sourceRaw };
}
export function filterCards(cards, query) {
  const needle = query.trim().toLocaleLowerCase();
  return needle ? cards.filter(card => `${card.title} ${card.subtitle}`.toLocaleLowerCase().includes(needle)) : cards;
}
