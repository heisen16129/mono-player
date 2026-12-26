import type { Context } from '@deepseek-ai/cordis';
import { ref } from 'vue';
import { registerFrontendShortcut } from '../../../plugin-host/ui/shortcutActions';

interface PlayerEqualizerPanel {
  open(): void;
  close(): void;
  toggle(): void;
}

export function createEqualizerDialogActions(ctx: Context, playerPanel: () => PlayerEqualizerPanel | null) {
  const isOpen = ref(false);
  const actions = {
    open() { isOpen.value = true; },
    close() { isOpen.value = false; },
    toggle() { isOpen.value = !isOpen.value; },
    openPlayerEqualizer() { playerPanel()?.open(); },
    closePlayerEqualizer() { playerPanel()?.close(); },
    togglePlayerEqualizer() { playerPanel()?.toggle(); },
  };
  const serviceId = 'mono.audio-effects.dialog';
  ctx.provide(serviceId, actions);
  for (const [method, label, id] of [
    ['open', '打开音频效果器'],
    ['close', '关闭音频效果器'],
    ['toggle', '打开音频效果器/关闭音频效果器'],
    ['openPlayerEqualizer', '打开播放栏均衡器', 'open-player-equalizer'],
    ['closePlayerEqualizer', '关闭播放栏均衡器', 'close-player-equalizer'],
    ['togglePlayerEqualizer', '打开播放栏均衡器/关闭播放栏均衡器', 'toggle-player-equalizer'],
  ] as const) {
    ctx.effect(() => registerFrontendShortcut(ctx, {
      pluginId: 'mono.audio-effects', pluginName: '音频效果器', serviceId, method,
      contract: {
        shortcut: { id: id ?? method + '-audio-effects', label, icon: 'equalizer' },
      },
      invoke() { actions[method](); return null; },
    }));
  }
  return { isOpen, ...actions };
}
