import { loadSettingsGroups, readSetting } from '../../../plugin-host/ui/featureSettings';
import { beginDownloadSubmission, finishDownloadSubmission } from './pending';
import { usePluginContext } from '../../remote-client/vue';
import type {} from './index';
import type {} from '../../track-context-menu';
import { useNotifications } from '../../notifications/composables/useNotifications';
import type { Track } from '../../../types/music';
import type { DownloadTrackOptions } from './types';
import { getErrorMessage } from '../../../utils/error';

export function useDownloadActions() {
  const ctx = usePluginContext();

  const { notify } = useNotifications();
  async function download(track: Track, options: DownloadTrackOptions = {}) {
    if (!beginDownloadSubmission(track)) return;
    ctx.get('mono.track-context-menu')?.close();
    try {
      const service = ctx.get('mono.downloads');
      if (!service) throw new Error('Downloads service is unavailable');
      await loadSettingsGroups(['mono.download-service', 'mono.playback']);
      if (ctx.get('mono.downloads') !== service) return;
      const snapshot = service.state.getSnapshot();
      const key = `${track.sourceName ?? '本地'}:${track.sourceId ?? String(track.id)}`;
      if (snapshot.downloadedKeys.includes(key) || snapshot.pendingKeys.includes(key)) {
        notify(`已在下载列表中：${track.title}`); return;
      }
      await service.enqueue({
        usePlaybackSource: options.usePlaybackSource,
        track, downloadDir: readSetting('downloadDir'), qualityFallback: readSetting('qualityFallback'),
        preferredQuality: options.preferredQuality ?? null, lyricFormat: options.lyricFormat ?? null,
        trackLyrics: options.trackLyrics ?? null,
      });
      notify(`已添加到下载队列：${track.title}`, 'success');
    } catch (error) { notify(`${track.title} 下载失败：${getErrorMessage(error)}`); }
    finally { finishDownloadSubmission(track); }
  }
  return { download };
}
