import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useMarqueeLinkHover } from '../../../composables/useMarqueeLinkHover';

export function useTrackArtistMarquee(artistNames: () => string[]) {
  const container = shallowRef<HTMLElement | null>(null), text = shallowRef<HTMLElement | null>(null);
  const overflowing = ref(false), distance = ref(0);
  const hover = useMarqueeLinkHover(() => container.value, () => overflowing.value, '.track-artist-link');
  let observer: ResizeObserver | undefined;
  const marqueeStyle = computed(() => ({
    '--track-artist-marquee-distance': `${distance.value}px`,
    '--track-artist-marquee-duration': `${Math.max(1, distance.value / 35)}s`,
  }));

  function measure() {
    const root = container.value, label = text.value;
    if (!root || !label) return;
    overflowing.value = label.scrollWidth - root.clientWidth > 1;
    distance.value = label.scrollWidth + 36;
    void nextTick(hover.refresh);
  }
  function start(event: PointerEvent) {
    measure();
    hover.updatePointer(event);
    observer ??= new ResizeObserver(measure);
    if (container.value) observer.observe(container.value);
    if (text.value) observer.observe(text.value);
  }
  function stop() {
    observer?.disconnect();
    hover.clear();
  }
  watch(() => artistNames().join(' & '), () => { void nextTick(measure); });
  onScopeDispose(() => { stop(); container.value = null; text.value = null; });
  return {
    setContainer(node: unknown) { container.value = node as HTMLElement | null; },
    setText(node: unknown) { text.value = node as HTMLElement | null; },
    overflowing, marqueeStyle, start, updatePointer: hover.updatePointer, stop,
  };
}
