import { ref, onMounted, onScopeDispose } from 'vue';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import { getErrorMessage } from '../../../utils/error';

export type AudioOutputRemote = RemoteNamespace<'listDevices' | 'getState' | 'selectDevice', 'changed'>;
interface OutputDevice { id: string; name: string; isDefault: boolean }

export function useAudioOutputDevices(remote: AudioOutputRemote) {
  let active = true;
  let revision = 0;
  let close: (() => Promise<void>) | undefined;
  const selectedDeviceId = ref('');
  const outputDevices = ref<OutputDevice[]>([]);
  const loading = ref(false);
  const error = ref('');

  async function refreshOutputDevices() {
    if (!active) return;
    const request = ++revision;
    loading.value = true;
    error.value = '';
    try {
      const [devices, state] = await Promise.all([
        remote.listDevices<OutputDevice[]>({}),
        remote.getState<{ selectedDeviceId: string }>({}),
      ]);
      if (!active || request !== revision) return;
      if (!Array.isArray(devices) || devices.some(device => !device || typeof device.id !== 'string' || typeof device.name !== 'string') || typeof state?.selectedDeviceId !== 'string') {
        throw new Error('Invalid audio output response');
      }
      outputDevices.value = devices;
      selectedDeviceId.value = state.selectedDeviceId;
    } catch (cause) {
      if (active && request === revision) error.value = getErrorMessage(cause);
    } finally {
      if (active && request === revision) loading.value = false;
    }
  }

  async function setAudioOutputDevice(deviceId: string) {
    error.value = '';
    try {
      await remote.selectDevice({ deviceId: deviceId || null });
      if (active) await refreshOutputDevices();
    } catch (cause) {
      if (active) error.value = getErrorMessage(cause);
    }
  }

  onMounted(async () => {
    try {
      const subscription = await remote.$subscribe('changed', refreshOutputDevices);
      close = () => subscription.close();
      if (!active) { await close(); return; }
      void subscription.done.catch(cause => { if (active) error.value = getErrorMessage(cause); });
      await refreshOutputDevices();
    } catch (cause) {
      if (active) error.value = getErrorMessage(cause);
    }
  });
  onScopeDispose(() => {
    active = false;
    revision++;
    void close?.().catch(cause => console.warn('Audio output unsubscribe failed', cause));
  });
  return { selectedDeviceId, outputDevices, loading, error, refreshOutputDevices, setAudioOutputDevice };
}
