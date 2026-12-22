import type { Context } from '@deepseek-ai/cordis';
import { effectScope, type Ref } from 'vue';
import { useLyricsRendererSettings } from '../lyrics-renderers/useSettings';
import type { RemoteContext } from '../remote-client/service';
import { registerFrontendShortcut } from '../../plugin-host/ui/shortcutActions';

interface LyricsStyleDialogService {
  open(): void;
  close(): void;
  toggle(): void;
  nextStyle(): Promise<void>;
  randomStyle(): Promise<void>;
}

const serviceId = 'mono.lyrics-style.dialog';

export function provideLyricsStyleDialog(ctx: Context, isOpen: Ref<boolean>) {
  const scope = effectScope(true);
  const settings = scope.run(() => useLyricsRendererSettings(() => ctx as RemoteContext))!;
  ctx.effect(() => () => scope.stop());

  const dialog: LyricsStyleDialogService = {
    open() { isOpen.value = true; },
    close() { isOpen.value = false; },
    toggle() { isOpen.value = !isOpen.value; },
    async nextStyle() {
      await settings.hydrateLyricsRendererSettings();
      const styles = settings.rendererPlugins.value;
      if (styles.length < 2) return;
      const current = styles.findIndex(style => style.id === settings.activeRenderer.value?.id);
      settings.selectLyricsRenderer(styles[(current + 1) % styles.length].id);
    },
    async randomStyle() {
      await settings.hydrateLyricsRendererSettings();
      const current = settings.activeRenderer.value?.id;
      const alternatives = settings.rendererPlugins.value.filter(style => style.id !== current);
      const next = alternatives[Math.floor(Math.random() * alternatives.length)];
      if (next) settings.selectLyricsRenderer(next.id);
    },
  };
  ctx.provide(serviceId, dialog);
  for (const [method, label, id] of [
    ['open', '打开歌词样式'],
    ['close', '关闭歌词样式'],
    ['toggle', '打开歌词样式/关闭歌词样式'],
    ['nextStyle', '切换歌词样式', 'next-lyrics-style'],
    ['randomStyle', '随机歌词样式', 'random-lyrics-style'],
  ] as const) {
    ctx.effect(() => registerFrontendShortcut(ctx, {
      pluginId: 'mono.settings-lyrics-ui',
      pluginName: '歌词设置页面',
      serviceId,
      method,
      contract: {
        shortcut: { id: id ?? method + '-lyrics-style', label },
      },
      async invoke() { await dialog[method](); return null; },
    }));
  }
  return dialog;
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.lyrics-style.dialog': LyricsStyleDialogService;
  }
}
