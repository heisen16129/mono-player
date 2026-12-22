import { computed, nextTick, onMounted, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';
import { useFixedDurationScroll } from '../../../composables/useFixedDurationScroll';

const BUFFER_ROWS = 8;

function trackId(track: number | { id: number } | undefined) {
  return typeof track === 'number' ? track : track?.id;
}

export function useTrackTableVirtualScroll<T extends number | { id: number }>(options: {
  tracks: MaybeRefOrGetter<readonly T[]>;
  rowHeight: MaybeRefOrGetter<number>;
}) {
  const { scrollTo, cancel } = useFixedDurationScroll();
  const rowsElement = ref<HTMLElement>();
  const viewport = ref({ offset: 0, height: 0 });
  let scroller: HTMLElement | undefined, scrollTarget: HTMLElement | Window | undefined;
  let observer: ResizeObserver | undefined, frame: number | undefined;
  const range = computed(() => {
    const count = toValue(options.tracks).length, size = toValue(options.rowHeight);
    const { offset, height } = viewport.value;
    const start = Math.min(count, Math.max(0, Math.floor(offset / size) - BUFFER_ROWS));
    const end = Math.min(count, Math.max(start, Math.ceil((offset + (height || size * 12)) / size) + BUFFER_ROWS));
    return { start, end };
  });
  const visibleTracks = computed(() => toValue(options.tracks).slice(range.value.start, range.value.end));
  const paddingTop = computed(() => range.value.start * toValue(options.rowHeight));
  const paddingBottom = computed(() => (toValue(options.tracks).length - range.value.end) * toValue(options.rowHeight));

  function viewportTop() {
    return scrollTarget === window ? 0 : scroller!.getBoundingClientRect().top + scroller!.clientTop;
  }
  function viewportHeight() {
    return scrollTarget === window ? window.innerHeight : scroller!.clientHeight;
  }
  function measure() {
    if (!rowsElement.value || !scroller) return;
    viewport.value = { offset: viewportTop() - rowsElement.value.getBoundingClientRect().top, height: viewportHeight() };
  }
  function scheduleMeasure() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => { frame = undefined; measure(); });
  }
  function scrollToIndex(index: number, center = false) {
    if (!rowsElement.value || !scroller || !scrollTarget) return;
    const size = toValue(options.rowHeight);
    const bodyTop = rowsElement.value.getBoundingClientRect().top - viewportTop() + scroller.scrollTop;
    const top = Math.max(0, bodyTop + index * size - (center ? (viewportHeight() - size) / 2 : 0));
    scrollTo(scroller, top);
    measure();
  }
  async function scrollToTrack(id: number) {
    await nextTick();
    const index = toValue(options.tracks).findIndex(track => trackId(track) === id);
    if (index >= 0) scrollToIndex(index, true);
  }

  onMounted(() => {
    let element = rowsElement.value?.parentElement;
    while (element && !/(auto|scroll|overlay)/.test(getComputedStyle(element).overflowY)) element = element.parentElement;
    scroller = element ?? (document.scrollingElement as HTMLElement);
    scrollTarget = scroller === document.scrollingElement ? window : scroller;
    scrollTarget.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure);
    observer = new ResizeObserver(scheduleMeasure);
    observer.observe(scroller);
    observer.observe(rowsElement.value!);
    measure();
  });
  watch(() => toValue(options.tracks), (tracks, previous) => {
    // Keep the position for metadata updates and appended search results.
    if (tracks.length < previous.length || trackId(tracks[0]) !== trackId(previous[0])) {
      cancel();
      scrollTarget?.scrollTo({ top: 0, behavior: 'instant' });
    }
    measure();
  }, { flush: 'post' });
  watch(() => toValue(options.rowHeight), scheduleMeasure, { flush: 'post' });
  onScopeDispose(() => {
    scrollTarget?.removeEventListener('scroll', scheduleMeasure);
    window.removeEventListener('resize', scheduleMeasure);
    observer?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  });

  function setRowsElement(element: unknown) { rowsElement.value = element as HTMLElement | undefined; }
  return { setRowsElement, visibleTracks, startIndex: computed(() => range.value.start), paddingTop, paddingBottom, scrollToTrack };
}
