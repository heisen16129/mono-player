import { shallowRef } from 'vue';
import fields from '../../../packages/plugin-contracts/src/settings-fields.json';
import type { PlayerSettings } from '../../types/music';
import { fallbackSettings } from '../../stores/player/constants';
import { preferredLocale } from '../../plugins/ui-language/locale';
import { libraryDirectories } from '../../plugins/library/store/projection';
import type { createSettingsLoading } from './settingsLoading';

const owners = new Map(Object.entries(fields).flatMap(([namespace, keys]) =>
  keys.map(key => [key, namespace] as const)));
const active = shallowRef<ReturnType<typeof createSettingsLoading>>();
let reportError: ((error: unknown) => void) | undefined;

export function bindFeatureSettings(service: typeof active.value, report: (error: unknown) => void) {
  active.value = service;
  reportError = report;
}

export function readSetting<K extends keyof PlayerSettings>(key: K): PlayerSettings[K] {
  if (key === 'locale') return preferredLocale.value as PlayerSettings[K];
  if (key === 'musicDirs' && libraryDirectories.value) return libraryDirectories.value as PlayerSettings[K];
  if (key === 'musicDir' && libraryDirectories.value) return (libraryDirectories.value[0] ?? '') as PlayerSettings[K];
  const namespace = owners.get(key);
  const settings = namespace && active.value?.current(namespace);
  return settings && Object.hasOwn(settings, key) ? settings[key] as PlayerSettings[K] : fallbackSettings[key];
}

export function saveSetting<K extends keyof PlayerSettings>(key: K, value: PlayerSettings[K]) {
  const namespace = owners.get(key);
  if (namespace) saveSettings(namespace, { [key]: value });
}

export function whenSettingsSaved(namespace: string) {
  return active.value?.whenSaved(namespace) ?? Promise.resolve();
}

export async function loadSettingsGroups(namespaces: readonly string[]) {
  const settings = active.value;
  await Promise.all(namespaces.map(namespace => settings?.load(namespace)));
}

export function saveSettings(namespace: string, patch: Record<string, unknown>) {
  const settings = active.value;
  if (!settings) {
    reportError?.(new Error('Settings owner is unavailable'));
    return;
  }
  void Promise.resolve().then(() => settings.update(namespace, patch)).catch(error => {
    if (active.value === settings) reportError?.(error);
  });
}
