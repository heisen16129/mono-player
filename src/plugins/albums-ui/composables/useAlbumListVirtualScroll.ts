import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type { LibraryStatistics } from '../../../types/library';
import type { AlbumViewState } from '../state';
import { useFixedDurationScroll } from '../../../composables/useFixedDurationScroll';

const ROW_HEIGHT = 48, ROW_GAP = 2, ROW_STEP = ROW_HEIGHT + ROW_GAP;
const BUFFER_ROWS = 8;

export function useAlbumListVirtualScroll(albums: () => LibraryStatistics['albums'], state: Pick<AlbumViewState, 'scrollTop' | 'locateRequest'>) {
  const albumList = shallowRef<HTMLElement | null>(null);
  const viewport = ref({ top: state.scrollTop.value, height: 0 });
  const { scrollTo, cancel } = useFixedDurationScroll();
  let scroller: HTMLElement | null = null, observer: ResizeObserver | undefined, frame: number | undefined;
  const range = computed(() => {
    const count = albums().length, height = viewport.value.height || ROW_STEP * 12;
    const top = Math.min(viewport.value.top, Math.max(0, count * ROW_STEP - ROW_GAP - height));
    return {
      start: Math.max(0, Math.floor(top / ROW_STEP) - BUFFER_ROWS),
      end: Math.min(count, Math.ceil((top + height) / ROW_STEP) + BUFFER_ROWS),
    };
  });
  const visibleAlbums = computed(() => albums().slice(range.value.start, range.value.end));
  const listStyle = computed(() => ({
    paddingTop: `${range.value.start * ROW_STEP}px`,
    paddingBottom: `${(albums().length - range.value.end) * ROW_STEP}px`,
    '--album-row-height': `${ROW_HEIGHT}px`,
    '--album-row-gap': `${ROW_GAP}px`,
  }));

  function measure() {
    if (scroller) {
      viewport.value = { top: scroller.scrollTop, height: scroller.clientHeight };
      state.scrollTop.value = scroller.scrollTop;
    }
  }
  function setAlbumList(node: unknown) { albumList.value = node as HTMLElement | null; }
  function scheduleMeasure() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => { frame = undefined; measure(); });
  }
  watch([() => state.locateRequest.value, albums], async () => {
    if (!state.locateRequest.value) return;
    await nextTick();
    const request = state.locateRequest.value;
    if (!scroller || !request) return;
    const index = albums().findIndex(album => album.name === request.name);
    if (index < 0) return;
    state.locateRequest.value = null;
    scrollTo(scroller, index * ROW_STEP - (scroller.clientHeight - ROW_HEIGHT) / 2);
  }, { immediate: true, flush: 'post' });
  watch(albums, (items, previous) => {
    if (items.length < previous.length || items[0]?.name !== previous[0]?.name) {
      cancel();
      scroller?.scrollTo({ top: 0, behavior: 'instant' });
    }
    measure();
  }, { flush: 'post' });

  onMounted(() => {
    scroller = albumList.value;
    if (!scroller) return;
    scroller.addEventListener('scroll', scheduleMeasure, { passive: true });
    observer = new ResizeObserver(scheduleMeasure);
    observer.observe(scroller);
    if (scroller.scrollTop !== state.scrollTop.value) scroller.scrollTo({ top: state.scrollTop.value, behavior: 'instant' });
    measure();
  });
  onScopeDispose(() => {
    if (scroller) state.scrollTop.value = scroller.scrollTop;
    scroller?.removeEventListener('scroll', scheduleMeasure);
    observer?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    scroller = null;
  });
  return { setAlbumList, visibleAlbums, listStyle };
}
