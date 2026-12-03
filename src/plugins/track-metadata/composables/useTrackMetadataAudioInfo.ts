import { ref } from 'vue';
import { useTrackInfoService } from '../../../plugin-host/ui/context';
import type { TrackAudioInfo } from '../../../../packages/plugin-contracts/src/track-info';
import type { Track } from '../../../types/music';

export function useTrackMetadataAudioInfo() {
  const service = useTrackInfoService();
  const audioInfo = ref<TrackAudioInfo | null>(null);
  let audioInfoLoadId = 0;

  function stopAudioInfoLoading() {
    audioInfoLoadId += 1;
  }

  async function loadAudioInfo(track: Track) {
    const currentLoadId = ++audioInfoLoadId;
    audioInfo.value = null;

    const provider = service.value;
    if (!provider) return;
    const info = await provider.readAudioInfo({ path: track.path }).catch(() => null);
    if (service.value !== provider) return;
    if (currentLoadId !== audioInfoLoadId) return;
    audioInfo.value = info;
  }

  return {
    audioInfo,
    loadAudioInfo,
    stopAudioInfoLoading,
  };
}
