import type { ComputedRef } from 'vue';
import type { ServiceShortcut } from './types/shortcuts';
import { isEditableShortcutTarget, normalizeShortcutValue, shortcutFromKeyboardEvent, shortcutWithModifiers } from './utils/shortcuts';

interface InAppShortcutsOptions {
  enabled: ComputedRef<boolean>;
  findServiceShortcut: (key: string, trigger?: ServiceShortcut['trigger']) => ServiceShortcut | undefined;
  invoke: (binding: ServiceShortcut) => void;
}

export function listenForShortcuts(options: InAppShortcutsOptions) {
  const { enabled, findServiceShortcut, invoke } = options;
  const presses = new Map<string, { held: boolean; hold?: number; repeat?: number; single: () => void; double?: ServiceShortcut }>();
  const taps = new Map<string, number>();
  function handleKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || !enabled.value || isEditableShortcutTarget(event.target)) return;
    const shortcut = normalizeShortcutValue(shortcutFromKeyboardEvent(event));
    if (!shortcut) return;
    const binding = findServiceShortcut(shortcut);
    const double = findServiceShortcut(shortcut, 'double');
    const hold = findServiceShortcut(shortcut, 'hold');
    if (!binding && !double && !hold) return;
    event.preventDefault();
    const single = () => {
      if (!enabled.value) return;
      if (binding && findServiceShortcut(shortcut)?.id === binding.id) invoke(binding);
    };
    if (!double && !hold) {
      if (!event.repeat) single();
      return;
    }
    if (event.repeat || presses.has(event.code)) return;
    const tap = taps.get(shortcut);
    const press = { held: false, single, double, hold: undefined as number | undefined, repeat: undefined as number | undefined };
    presses.set(event.code, press);
    if (tap !== undefined && double) {
      window.clearTimeout(tap);
      taps.delete(shortcut);
      press.held = true;
      invoke(double);
    } else if (hold) {
      press.hold = window.setTimeout(() => {
        if (!enabled.value || findServiceShortcut(shortcut, 'hold')?.id !== hold.id) return;
        press.held = true;
        invoke(hold);
        if (!hold.repeatWhileHeld) return;
        press.repeat = window.setInterval(() => {
          if (!enabled.value || findServiceShortcut(shortcut, 'hold')?.id !== hold.id) {
            window.clearInterval(press.repeat);
            return;
          }
          invoke(hold);
        }, 100);
      }, 500);
    }
  }
  function handleKeyup(event: KeyboardEvent) {
    const press = presses.get(event.code);
    if (!press) return;
    presses.delete(event.code);
    window.clearTimeout(press.hold);
    window.clearInterval(press.repeat);
    if (press.held) return;
    if (!press.double) {
      press.single();
      return;
    }
    const shortcut = normalizeShortcutValue(press.double.shortcut);
    taps.set(shortcut, window.setTimeout(() => {
      taps.delete(shortcut);
      press.single();
    }, 250));
  }
  function handleMouse(event: MouseEvent) {
    if (event.defaultPrevented || !enabled.value || isEditableShortcutTarget(event.target)) return;
    const key = ({ 1: 'middle', 3: 'back', 4: 'forward' } as Record<number, string>)[event.button];
    const binding = key && findServiceShortcut(normalizeShortcutValue(shortcutWithModifiers(event, key)), 'mouse');
    if (!binding) return;
    event.preventDefault();
    invoke(binding);
  }
  function reset() {
    for (const press of presses.values()) {
      window.clearTimeout(press.hold);
      window.clearInterval(press.repeat);
    }
    for (const tap of taps.values()) window.clearTimeout(tap);
    presses.clear();
    taps.clear();
  }
  document.addEventListener('keydown',handleKeydown);
  window.addEventListener('keyup', handleKeyup, true);
  document.addEventListener('auxclick', handleMouse);
  window.addEventListener('blur', reset);
  return () => {
    reset();
    document.removeEventListener('keydown', handleKeydown);
    window.removeEventListener('keyup', handleKeyup, true);
    document.removeEventListener('auxclick', handleMouse);
    window.removeEventListener('blur', reset);
  };
}
