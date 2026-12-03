import { useTrackCoverService } from '../../track-cover/composables/useTrackCoverService';
import { ref } from 'vue';
import { artworkDisplaySrc } from '../../../platform/images';
import type { Track } from '../../../types/music';

export function useTrackMetadataCoverPreview() {
  const { readTrackCoverOriginal } = useTrackCoverService();
  const coverPreviewUrl = ref('');
  let loadRequestId = 0;

  async function loadCoverPreview(track: Track) {
    const requestId = ++loadRequestId;
    coverPreviewUrl.value = '';
    try {
      const originalPath = await readTrackCoverOriginal(track.path);
      if (requestId !== loadRequestId) return;
      if (!originalPath) return;
      coverPreviewUrl.value = artworkDisplaySrc(originalPath);
    } catch {
      if (requestId === loadRequestId) coverPreviewUrl.value = '';
    }
  }

  function handleCoverError() {
    coverPreviewUrl.value = '';
  }

  function stopCoverPreviewLoading() {
    loadRequestId += 1;
    coverPreviewUrl.value = '';
  }

  return {
    coverPreviewUrl,
    handleCoverError,
    loadCoverPreview,
    stopCoverPreviewLoading,
  };
}
