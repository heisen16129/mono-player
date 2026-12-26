import type { LyricsPageService } from './actions';
import type { Context } from '@deepseek-ai/cordis';
import { registerFrontendShortcut } from '../../plugin-host/ui/shortcutActions';

export function registerLyricsPageShortcuts(ctx: Context, service: LyricsPageService) {
  const actions = [
    { method: 'toggle', id: 'toggle-lyrics-page', label: '打开歌词页/关闭歌词页', icon: 'lyrics', invoke: () => service.toggle() },
    { method: 'open', id: 'open-lyrics-page', label: '打开歌词页', icon: 'lyrics', invoke: () => {
      if (!service.getSnapshot().isLyricsOpen) service.toggle();
    } },
    { method: 'close', id: 'close-lyrics-page', label: '关闭歌词页', icon: 'lyrics', invoke: () => service.close() },
    { method: 'toggleFullscreen', id: 'toggle-fullscreen', label: '切换全屏', invoke: service.toggleFullscreen },
    { method: 'openFullscreen', id: 'open-fullscreen', label: '打开全屏', invoke: service.openFullscreen },
    { method: 'closeFullscreen', id: 'close-fullscreen', label: '关闭全屏', invoke: service.closeFullscreen },
  ];
  for (const { method, id, label, icon, invoke } of actions) {
    ctx.effect(() => registerFrontendShortcut(ctx, {
      pluginId: 'mono.lyrics-page-ui',
      pluginName: '歌词页面',
      serviceId: 'mono.lyrics-page-ui.presentation',
      method,
      contract: {
        shortcut: { id, label, icon },
      },
      async invoke() { await invoke(); return null; },
    }));
  }
}
