import { toggleDesktopLyricsWindow } from './desktopLyrics';
import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../../remote-client/service';
import { registerFrontendShortcut } from '../../../plugin-host/ui/shortcutActions';
import type { DesktopStyles } from '../styles';
import { defaultDesktopAppearance, updateDesktopAppearance } from './desktopLyricsAppearance';

export function registerStyleShortcuts(ctx: Context, settings: RemoteContext, styles: DesktopStyles) {
  const serviceId = 'mono.desktop-lyrics.styles';
  function select(random: boolean) {
    return updateDesktopAppearance(settings, appearance => {
      const entries = styles.entries.value;
      if (entries.length < 2) return {};
      const current = Math.max(0, entries.findIndex(entry => entry.value === appearance.style));
      const offset = random ? 1 + Math.floor(Math.random() * (entries.length - 1)) : 1;
      return { style: entries[(current + offset) % entries.length].value };
    });
  }

  function playback() {
    const service = ctx.get('mono.playback');
    if (!service) throw Error('Playback service is unavailable');
    return service;
  }

  const service = {
    openWindow: () => playback().openDesktopWindow(),
    closeWindow: () => playback().closeDesktopWindow(),
    toggleWindow: () => toggleDesktopLyricsWindow(playback()),
    toggleLock: () => updateDesktopAppearance(settings, ({ locked }) => ({ locked: !locked })),
    increaseSize: () => updateDesktopAppearance(settings, ({ scale }) => ({ scale: Math.round((scale + 0.05) * 100) / 100 })),
    decreaseSize: () => updateDesktopAppearance(settings, ({ scale }) => ({ scale: Math.round((scale - 0.05) * 100) / 100 })),
    resetSize: () => updateDesktopAppearance(settings, () => ({ scale: defaultDesktopAppearance.scale }), false),
    nextDesktopStyle: () => select(false),
    randomDesktopStyle: () => select(true),
  };
  ctx.provide(serviceId, service);
  for (const [method, id, label, icon] of [
    ['openWindow', 'open-desktop-lyrics', '打开桌面歌词', 'desktop-lyrics'],
    ['closeWindow', 'close-desktop-lyrics', '关闭桌面歌词', 'desktop-lyrics'],
    ['toggleWindow', 'toggle-desktop-lyrics', '打开桌面歌词/关闭桌面歌词', 'desktop-lyrics'],
    ['toggleLock', 'toggle-desktop-lyrics-lock', '锁定/解锁桌面歌词'],
    ['increaseSize', 'increase-desktop-lyrics-size', '增大桌面歌词'],
    ['decreaseSize', 'decrease-desktop-lyrics-size', '缩小桌面歌词'],
    ['resetSize', 'reset-desktop-lyrics-size', '恢复桌面歌词大小'],
    ['nextDesktopStyle', 'next-desktop-style', '切换桌面歌词样式'],
    ['randomDesktopStyle', 'random-desktop-style', '随机桌面歌词样式'],
  ] as const) {
    ctx.effect(() => registerFrontendShortcut(ctx, {
      pluginId: 'mono.desktop-lyrics', pluginName: '桌面歌词', serviceId, method,
      contract: {
        shortcut: { id, label, icon },
      },
      async invoke() { await service[method](); return null; },
    }));
  }
}
