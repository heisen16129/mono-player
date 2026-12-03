import { onScopeDispose } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../download-service';
import { useNotifications } from '../notifications/composables/useNotifications';
import { getErrorMessage } from '../../utils/error';
import type { DownloadItem } from '../../types/music';

export function useDownloadPageActions() {
  const ctx = usePluginContext();
  const { notify } = useNotifications();
  let active = true;
  onScopeDispose(() => { active = false; });
  async function run(item: DownloadItem, method: 'pause' | 'resume' | 'retry' | 'clearRecord' | 'deleteFiles', label: string) {
    const service = ctx.get('mono.downloads');
    if (!service) return;
    const current = () => active && ctx.get('mono.downloads') === service;
    try {
      await service[method](item.id);
      if (!current()) return;
      notify(`已${label}：${item.title}`, 'success');
    } catch (error) { if (current()) notify(`${label}失败：${getErrorMessage(error)}`); }
  }
  return {
    pauseDownload: (item: DownloadItem) => run(item, 'pause', '暂停'),
    resumeDownload: (item: DownloadItem) => run(item, 'resume', '继续下载'),
    retryDownload: (item: DownloadItem) => run(item, 'retry', '重试下载'),
    clearRecord: (item: DownloadItem) => run(item, 'clearRecord', '清除下载记录'),
    deleteDownload: (item: DownloadItem) => run(item, 'deleteFiles', '删除本地下载'),
  };
}
