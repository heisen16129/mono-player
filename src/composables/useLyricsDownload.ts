import {onScopeDispose,type ComputedRef,type Ref} from 'vue';
import type {CoreDownloads} from '../../packages/plugin-contracts/src/downloads';
import type { usePlayerStore } from '../stores/player';
import type { Track, TrackLyrics } from '../types/music';
import { artistLabel } from '../utils/artist';
import { trackIdentityKey } from '../utils/trackKey';
import { getErrorMessage } from '../utils/error';
import { normalizeTrackLyrics, selectTrackLyricVariant } from '../utils/trackLyrics';

type PlayerStore = ReturnType<typeof usePlayerStore>;

interface LyricsDownloadOptions {
  downloads:Readonly<Ref<CoreDownloads|undefined>>;
  activeLyricFormats: ComputedRef<string[]>;
  activeLyrics: ComputedRef<TrackLyrics | null | undefined>;
  activeTrack: ComputedRef<Track | null>;
  closeMenu: () => void;
  onNotify: (message: string, variant?: 'success' | 'error') => void;
  player: PlayerStore;
}

function isOnlineTrackPath(path: string) {
  return /^https?:\/\//i.test(path) || path.startsWith('plugin://');
}

function localTrackFolder(path: string) {
  if (!path || isOnlineTrackPath(path)) return '';

  const normalizedPath = path.replace(/\//g, '\\');
  const separatorIndex = normalizedPath.lastIndexOf('\\');
  return separatorIndex > 0 ? normalizedPath.slice(0, separatorIndex) : '';
}

function lyricsDownloadTitle(track: Track) {
  const title = track.title.trim();
  const artist = artistLabel(track.artist, '').trim();
  if (!artist || title.endsWith(` - ${artist}`)) {
    return title;
  }
  return `${title} - ${artist}`;
}

export function useLyricsDownload({ downloads,activeLyricFormats, activeTrack, closeMenu, onNotify, player }: LyricsDownloadOptions) {
  let disposed=false;
  onScopeDispose(()=>{disposed=true;});
  function lyricsDownloadDir(track: Track) {
    return localTrackFolder(track.path) || player.settings.downloadDir;
  }

  function linkedLyricsLabel(track: Track) {
    const lyrics = normalizeTrackLyrics(track);
    const variant = selectTrackLyricVariant(track);
    if (variant?.sourceUrl) return variant.sourceUrl;
    if (lyrics?.providerName) return lyrics.providerName;
    if (isOnlineTrackPath(track.path)) return track.sourceName || '在线歌词';
    return '本地歌词';
  }

  async function rawLyricsForDownload(format: string) {
    const track = activeTrack.value;
    if (!track) return '';

    const sourceFormat = format === 'txt' && activeLyricFormats.value.includes('lrc') ? 'lrc' : format;
    return selectTrackLyricVariant(track, sourceFormat)?.content.trim() || '';
  }

  function hasDownloadableCover() {
    return Boolean(activeTrack.value?.associatedArtwork);
  }

  async function downloadLyrics(format: string) {
    if(disposed)return;
    const track = activeTrack.value;
    if (!track) {
      onNotify('当前歌曲没有可下载的歌词');
      return;
    }

    const downloadDir = lyricsDownloadDir(track);
    if (!downloadDir) {
      onNotify('请先在设置中选择下载位置');
      return;
    }

    const service=downloads.value;
    try {
      const rawLyrics = await rawLyricsForDownload(format);
      if(disposed || downloads.value!==service || trackIdentityKey(activeTrack.value)!==trackIdentityKey(track))return;
      if (!rawLyrics) {
        onNotify('当前歌曲没有可下载的歌词');
        return;
      }

      if(!service)throw new Error('下载服务不可用');
      await service.saveLyrics({
        downloadDir,
        title: lyricsDownloadTitle(track),
        artist: null,
        lyrics: rawLyrics,
        format,
      });
      if(disposed || downloads.value!==service || trackIdentityKey(activeTrack.value)!==trackIdentityKey(track))return;
      onNotify('下载成功', 'success');
      closeMenu();
    } catch (error) {
      if(disposed || downloads.value!==service || trackIdentityKey(activeTrack.value)!==trackIdentityKey(track))return;
      const message = getErrorMessage(error);
      onNotify(`歌词下载失败：${message}`);
    }
  }

  async function downloadCover() {
    if(disposed)return;
    const track = activeTrack.value;
    if (!track || !hasDownloadableCover()) {
      onNotify('当前歌曲没有可下载的封面');
      return;
    }

    if (!player.settings.downloadDir) {
      onNotify('请先在设置中选择下载位置');
      return;
    }

    const service=downloads.value;
    try {
      if(!service)throw new Error('下载服务不可用');
      onNotify('正在保存封面…');
      const result = await service.saveCover({
        downloadDir: player.settings.downloadDir,
        trackId: track.id,
        trackPath: track.path,
        title: track.title,
        artist: artistLabel(track.artist, ''),
        artworkUrl: track.associatedArtwork ?? null,
        mimeType: null,
        data: null,
      });
      if(disposed || downloads.value!==service || trackIdentityKey(activeTrack.value)!==trackIdentityKey(track))return;
      onNotify(result.embeddedInTrack ? '封面已写入歌曲文件' : '封面已保存为图片', 'success');
      closeMenu();
    } catch (error) {
      if(disposed || downloads.value!==service || trackIdentityKey(activeTrack.value)!==trackIdentityKey(track))return;
      const message = getErrorMessage(error);
      onNotify(`封面下载失败：${message}`);
    }
  }

  return {
    downloadCover,
    downloadLyrics,
    hasDownloadableCover,
    linkedLyricsLabel,
  };
}
