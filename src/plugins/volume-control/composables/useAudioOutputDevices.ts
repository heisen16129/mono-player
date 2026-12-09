import type { Context } from '@deepseek-ai/cordis';
import { computed, ref } from 'vue';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import { getErrorMessage } from '../../../utils/error';
import { createPanelSnapshot } from '../../ui-settings/panelSnapshot';

export type AudioOutputRemote = RemoteNamespace<'listDevices' | 'getState' | 'selectDevice', 'changed'>;
interface OutputDevice { id: string; name: string; isDefault: boolean }

export function createAudioOutputDevices(ctx: Context, remote: AudioOutputRemote) {
  const snapshot = createPanelSnapshot(ctx, 'playback', {
    id: 'mono.volume-control',
    async load() {
      const [devices, state] = await Promise.all([
        remote.listDevices<OutputDevice[]>({}),
        remote.getState<{ selectedDeviceId: string }>({}),
      ]);
      if (!Array.isArray(devices) || devices.some(device => !device || typeof device.id !== 'string' || typeof device.name !== 'string') || typeof state?.selectedDeviceId !== 'string') {
        throw new Error('Invalid audio output response');
      }
      return { devices, selectedDeviceId: state.selectedDeviceId };
    },
    async subscribe(change, disconnected) {
      const sub = await remote.$subscribe('changed', () => change());
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  const actionError = ref('');
  function refreshOutputDevices() {
    actionError.value = '';
    snapshot.invalidate();
  }
  async function setAudioOutputDevice(deviceId: string) {
    actionError.value = '';
    try {
      await remote.selectDevice({ deviceId: deviceId || null });
      snapshot.invalidate();
    } catch (cause) { actionError.value = getErrorMessage(cause); }
  }
  return {
    selectedDeviceId: computed(() => snapshot.value.value?.selectedDeviceId ?? ''),
    outputDevices: computed(() => snapshot.value.value?.devices ?? []),
    loading: snapshot.loading,
    error: computed(() => actionError.value || snapshot.error.value),
    refreshOutputDevices,
    setAudioOutputDevice,
  };
}

export type AudioOutputDevices = ReturnType<typeof createAudioOutputDevices>;
