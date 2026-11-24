import { useTrackCoverService } from './useTrackCoverService';
import { onScopeDispose, type ShallowRef } from 'vue';
import { useTrackDialogState } from '../plugins/track-metadata/useDialogState';
import type { AppTrackDialogsService } from '../types/appDialogs';
import type { Track } from '../types/music';
import type { TrackInfoService } from '../../packages/plugin-contracts/src/track-info';
import { getErrorMessage } from '../utils/error';

interface CoverCropPayload { imageDataUrl?: string; x: number; y: number; size: number }
interface UseCoverCropDialogOptions {
  trackInfo: ShallowRef<TrackInfoService | undefined>;
  dialogs: ShallowRef<AppTrackDialogsService | undefined>;
  isTrackPlaying: (track: Track) => boolean;
  queueTrackCoverEmbed: (track: Track, coverPath: string) => void;
  showToast: (message: string, variant?: 'success' | 'error') => void;
}

export function useCoverCropDialog({ trackInfo, dialogs, isTrackPlaying, queueTrackCoverEmbed, showToast }: UseCoverCropDialogOptions) {
  const { cropCoverImage, updateTrackCover } = useTrackCoverService(trackInfo);
  const { coverCropTrack, coverCropImagePath, isSavingCoverCrop } = useTrackDialogState(() => dialogs.value);
  let active = true;
  onScopeDispose(() => { active = false; });
  async function saveCoverCrop({ imageDataUrl, x, y, size }: CoverCropPayload) {
    const provider = dialogs.value;
    if (!active || !provider) return;
    const operation = provider.beginCoverSave();
    if (!operation) return;
    const current = () => active && dialogs.value === provider && provider.isCoverSaveCurrent(operation);
    try {
      if (!current()) return;
      const cropped = await cropCoverImage({ imageDataUrl, imagePath: operation.imagePath, x, y, size });
      if (!current()) return;
      const embedMetadata = !isTrackPlaying(operation.track);
      await updateTrackCover({ trackId: operation.track.id, path: operation.track.path, coverPath: cropped.path, embedMetadata });
      // A completed data write still needs its deferred embed even if its dialog was replaced.
      if (!active) return;
      if (!embedMetadata) queueTrackCoverEmbed(operation.track, cropped.path);
      if (current() && provider.completeCoverSave(operation)) showToast('封面已更新', 'success');
    } catch (error) {
      if (current()) showToast(`封面更新失败：${getErrorMessage(error)}`);
    } finally {
      provider.endCoverSave(operation);
    }
  }
  return {
    coverCropTrack, coverCropImagePath, isSavingCoverCrop, saveCoverCrop,
    closeCoverCropDialog() { if (active) dialogs.value?.closeCover(); },
  };
}
