import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import { SHORTCUT_SERVICE } from '../../../plugin-host/ui/shortcutActions';
import { savedBindings, shortcutEnabled } from './catalog';
import type { ServiceShortcut } from '../types/shortcuts';
import { isEditableShortcutTarget } from '../utils/shortcuts';

// Also includes application-only gestures sharing a registered global chord.
export const nativeHandledBindings = shallowRef(new Set<string>());
export const globalBindingError = shallowRef('');

export function bindGlobalShortcuts(ctx: Context, invoke: (binding: ServiceShortcut) => void) {
  if (!isTauri()) return () => {};

  const client = ctx['mono.remote-client'];
  let disposed = false;
  let pending = Promise.resolve();
  const listener = listen<string>('mono-global-shortcut', ({ payload }) => {
    if (disposed || !shortcutEnabled.value) return;
    const binding = savedBindings.value.find(item => item.id === payload && (item.global || nativeHandledBindings.value.has(item.id)) && item.enabled !== false);
    if (binding && (binding.global || (document.hasFocus() && !isEditableShortcutTarget(document.activeElement)))) invoke(binding);
  });
  const sync = (enabled: boolean) => {
    pending = pending.catch(() => {}).then(async () => {
      await listener;
      const result = await client.call<{ registered: string[]; handled: string[]; conflicts: string[] }>(
        SHORTCUT_SERVICE, 'syncGlobalBindings', { enabled: enabled && !disposed });
      nativeHandledBindings.value = new Set(result.handled);
      globalBindingError.value = result.conflicts.join('\n');
    }).catch(error => { globalBindingError.value = String(error); });
  };
  const stop = watch([savedBindings, shortcutEnabled], ([, enabled]) => sync(enabled), { immediate: true });
  return () => {
    disposed = true;
    stop();
    sync(false);
    void listener.then(unlisten => unlisten()).catch(() => {});
  };
}
