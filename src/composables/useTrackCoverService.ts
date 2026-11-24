import { useTrackInfoService } from '../plugin-host/ui/context';
import type { CropCoverImageRequest, UpdateTrackCoverRequest } from '../../packages/plugin-contracts/src/track-info';
import type { TrackInfoService } from '../../packages/plugin-contracts/src/track-info';
import type { ShallowRef } from 'vue';

export function useTrackCoverService(service: ShallowRef<TrackInfoService | undefined> = useTrackInfoService()) {
  const requireService = () => {
    if (!service.value) throw new Error('歌曲信息插件未运行');
    return service.value;
  };
  return {
    updateTrackCover: (request: UpdateTrackCoverRequest) => requireService().updateCover(request),
    cropCoverImage: ({ imageDataUrl, imagePath, x, y, size }: CropCoverImageRequest) => {
      if (imageDataUrl !== undefined) return requireService().cropCover({ imageDataUrl, x, y, size });
      return requireService().cropCover({ imagePath, x, y, size });
    },
    readTrackCoverOriginal: (path: string) => requireService().readCoverOriginal(path),
    openTrackInFolder: (path: string) => requireService().revealFile(path),
  };
}
