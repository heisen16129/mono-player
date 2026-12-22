import { watch, type Ref } from 'vue';

export function useBackgroundVideo(video: Readonly<Ref<HTMLVideoElement | null>>, source: () => string | null, suspended: () => boolean) {
  watch([video, source, suspended], ([element, , paused]) => {
    if (!element) return;
    if (paused) element.pause();
    else void element.play().catch(() => {});
  }, { flush: 'post' });
}
