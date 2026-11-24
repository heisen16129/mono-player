import { ref, shallowRef } from 'vue';
import { useFileSelection } from '../plugins/storage-files/vue';
import { settingsText } from '../plugins/ui-language/settingsText';
import type { LyricsBackgroundSettings } from '../types/music';

const imageExtensions = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
const videoExtensions = ['mp4', 'webm', 'mov', 'm4v'];
type MediaPatch = Pick<LyricsBackgroundSettings, 'source' | 'mediaPath' | 'mediaKind'>;

export function useLyricsBackgroundMediaSelection(apply: (patch: MediaPatch) => void, imageOnly = false) {
  const { selectMedia } = useFileSelection();
  const selectedPreview = shallowRef<NonNullable<Awaited<ReturnType<typeof selectMedia>>>>();
  const selecting = ref(false);
  let revision = 0;

  function releasePreview() {
    const previous = selectedPreview.value;
    selectedPreview.value = undefined;
    void previous?.close().catch(() => {});
  }

  async function chooseMedia() {
    const request = ++revision;
    selecting.value = true;
    try {
      const selected = await selectMedia({
        multiple: false,
        title: settingsText('choose.lyrics.background'),
        filters: [{
          name: imageOnly ? settingsText('image') : settingsText('images.and.videos'),
          extensions: imageOnly ? imageExtensions : [...imageExtensions, ...videoExtensions],
        }],
      });
      if (!selected) return;
      if (request !== revision) {
        await selected.close().catch(() => {});
        return;
      }
      releasePreview();
      selectedPreview.value = selected;
      const extension = selected.path.split('.').pop()?.toLowerCase() ?? '';
      apply({ source: 'media', mediaPath: selected.path, mediaKind: videoExtensions.includes(extension) ? 'video' : 'image' });
    } finally {
      if (request === revision) selecting.value = false;
    }
  }

  function clearMedia() {
    revision++;
    selecting.value = false;
    releasePreview();
    apply({ source: 'cover', mediaPath: '', mediaKind: 'image' });
  }

  return { chooseMedia, clearMedia, selectedPreview, selecting, releasePreview };
}
