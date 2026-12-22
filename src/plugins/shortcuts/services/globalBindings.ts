import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { SHORTCUT_SERVICE } from '../../../plugin-host/ui/shortcutActions';
import { savedBindings } from './catalog';
import type { ServiceShortcut } from '../types/shortcuts';

export const registeredGlobalBindings = shallowRef(new Set<string>());
export const globalBindingError = shallowRef('');

export function bindGlobalShortcuts(ctx: Context, invoke: (binding: ServiceShortcut) => void) {
  if (!isTauri()) return () => {};

  const client = ctx['mono.remote-client'];
  let disposed = false;
  let pending = Promise.resolve();
  const listener = listen<string>('mono-global-shortcut', ({ payload }) => {
    if (disposed || !readSetting('enableAppShortcuts')) return;
    const binding = savedBindings.value.find(item => item.id === payload && item.global && item.enabled !== false);
    if (binding) invoke(binding);
  });
  const sync = (enabled: boolean) => {
    pending = pending.catch(() => {}).then(async () => {
      await listener;
      const result = await client.call<{ registered: string[]; conflicts: string[] }>(
        SHORTCUT_SERVICE, 'syncGlobalBindings', { enabled: enabled && !disposed });
      registeredGlobalBindings.value = new Set(result.registered);
      globalBindingError.value = result.conflicts.join('\n');
    }).catch(error => { globalBindingError.value = String(error); });
  };
  const stop = watch([savedBindings, () => readSetting('enableAppShortcuts')], ([, enabled]) => sync(enabled), { immediate: true });
  return () => {
    disposed = true;
    stop();
    sync(false);
    void listener.then(unlisten => unlisten()).catch(() => {});
  };
}
