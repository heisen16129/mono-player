import { onScopeDispose,ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { artworkDominantColor } from '../plugins/track-cover/utils/palette';
import { useArtworkResources } from './useArtworkResource';

export function useArtworkDominantColor(
  source: MaybeRefOrGetter<string | null | undefined>,
  enabled: MaybeRefOrGetter<boolean> = true,
  loading: MaybeRefOrGetter<boolean> = false,
) {
  const dominantColor = ref('');
  const resources=useArtworkResources();
  let requestId = 0;
  onScopeDispose(()=>{requestId++;});

  watch(
    () => [toValue(source)?.trim() ?? '', toValue(enabled), toValue(loading)] as const,
    ([url, isEnabled, isLoading]) => {
      const currentRequestId = ++requestId;
      // Keep the displayed color until the replacement cover has been sampled.
      if (!isEnabled || !resources) { dominantColor.value = ''; return; }
      if (!url) { if (!isLoading) dominantColor.value = ''; return; }
      void resources.samplingSource(url).then(source => {
        if (currentRequestId !== requestId) return '';
        return artworkDominantColor(source,pixels=>resources.palette(pixels));
      }).then((color) => {
        if (currentRequestId === requestId) dominantColor.value = color;
      }).catch(error=>{if(currentRequestId===requestId){dominantColor.value='';console.warn('Artwork color sampling failed', error);}});
    },
    { immediate: true },
  );

  return dominantColor;
}
