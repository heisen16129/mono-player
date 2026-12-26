import { computed, ref } from 'vue';
import { Channel, invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { getErrorMessage } from '../../../utils/error';
const currentVersion = ref('');
const version = ref<string>();
const notes = ref('');
const phase = ref<'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'downloaded' | 'installing'>('idle');
const error = ref('');
const received = ref(0);
const total = ref<number>();
export function useAppUpdate() {
  void getVersion().then(value => currentVersion.value = value).catch(() => {});
  const busy = computed(() => ['checking', 'downloading', 'installing'].includes(phase.value));
  async function check() {
    if (busy.value) return;
    error.value = ''; phase.value = 'checking';
    try {
      const result = await invoke<{ currentVersion: string; version?: string; notes?: string }>('app_update_check');
      currentVersion.value = result.currentVersion; version.value = result.version; notes.value = result.notes || '';
      phase.value = result.version ? 'available' : 'latest';
    } catch (e) { error.value = getErrorMessage(e); phase.value = 'idle'; }
  }
  async function download() {
    if (busy.value) return;
    error.value = ''; phase.value = 'downloading'; received.value = 0; total.value = undefined;
    const progress = new Channel<{ received: number; total?: number }>();
    progress.onmessage = value => { received.value = value.received; total.value = value.total; };
    try { await invoke('app_update_download', { progress }); phase.value = 'downloaded'; }
    catch (e) { error.value = getErrorMessage(e); phase.value = 'available'; }
  }
  async function install() {
    if (phase.value !== 'downloaded') return;
    error.value = ''; phase.value = 'installing';
    try { await invoke('app_update_install'); }
    catch (e) { error.value = getErrorMessage(e); phase.value = 'downloaded'; }
  }
  return { currentVersion, version, notes, phase, error, received, total, busy, check, download, install };
}
