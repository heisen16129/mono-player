import type { Context } from '@deepseek-ai/cordis';
import { nextTick, ref } from 'vue';
import { registerFrontendShortcut } from '../../../plugin-host/ui/shortcutActions';

interface ShortcutPanelService { open(): Promise<void> }
const serviceId = 'mono.shortcuts.panel';
export function provideShortcutPanel(ctx: Context) {
  const isOpen = ref(false);
  let opening: Promise<void> | undefined;
  let returnFocus: HTMLElement | undefined;
  let active = true;
  const service: ShortcutPanelService = {
    open() {
      if (opening) return opening;
      if (isOpen.value && document.hasFocus()) return Promise.resolve();
      if (!isOpen.value) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      opening = (async () => {
        // A global shortcut can be pressed while Mono is hidden or inactive.
        // Restore the existing main window through the authorized Desktop service.
        if (!document.hasFocus()) await ctx['mono.remote-client'].call('mono.tray-desktop-service', 'openMainView', {});
        if (active) isOpen.value = true;
      })().finally(() => { opening = undefined; });
      return opening;
    },
  };
  function close() {
    isOpen.value = false;
    const target = returnFocus;
    returnFocus = undefined;
    void nextTick(() => { if (target?.isConnected) target.focus({ preventScroll: true }); });
  }
  ctx.provide(serviceId, service);
  ctx.effect(() => registerFrontendShortcut(ctx, {
    pluginId: 'mono.shortcuts', pluginName: '快捷键', serviceId, method: 'open',
    contract: { shortcut: { id: 'open-shortcut-panel', label: '打开键位面板', icon: 'keyboard' } },
    async invoke() { await service.open(); return null; },
  }));
  ctx.effect(() => () => { active = false; isOpen.value = false; returnFocus = undefined; });
  return { isOpen, close };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.shortcuts.panel': ShortcutPanelService }
}
