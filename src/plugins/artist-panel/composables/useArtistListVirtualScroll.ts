import { computed, shallowRef, watch } from 'vue';
import type { ShallowRef } from 'vue';
import { useFixedDurationScroll } from '../../../composables/useFixedDurationScroll';
import type { ArtistGroup } from '../../../types/library';

const ROW_HEIGHT = 48;
const ROW_GAP = 2;
const ROW_STEP = ROW_HEIGHT + ROW_GAP;
const BUFFER_ROWS = 8;

export function useArtistListVirtualScroll(
  artistList: Readonly<ShallowRef<HTMLElement | null>>,
  groups: () => ArtistGroup[],
  selectedName: () => string | undefined,
) {
  const viewport = shallowRef({ top: 0, height: 0 });
  const { scrollTo, cancel } = useFixedDurationScroll();

  const range = computed(() => {
    const count = groups().length;
    const height = viewport.value.height || 12 * ROW_STEP;
    const top = Math.min(viewport.value.top, Math.max(0, count * ROW_STEP - ROW_GAP - height));
    return {
      start: Math.max(0, Math.floor(top / ROW_STEP) - BUFFER_ROWS),
      end: Math.min(count, Math.ceil((top + height) / ROW_STEP) + BUFFER_ROWS),
    };
  });
  const visibleArtists = computed(() => groups().slice(range.value.start, range.value.end));
  const listStyle = computed(() => ({
    paddingTop: `${range.value.start * ROW_STEP}px`,
    paddingBottom: `${(groups().length - range.value.end) * ROW_STEP}px`,
    '--artist-row-height': `${ROW_HEIGHT}px`,
    '--artist-row-gap': `${ROW_GAP}px`,
  }));

  function measure() {
    const list = artistList.value;
    if (list) viewport.value = { top: list.scrollTop, height: list.clientHeight };
  }

  watch(artistList, (list, _, onCleanup) => {
    if (!list) return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    onCleanup(() => observer.disconnect());
    measure();
  }, { flush: 'post' });

  const selectedIndex = computed(() => groups().findIndex(group => group.name === selectedName()));
  watch([artistList, selectedIndex, selectedName], ([list, index]) => {
    cancel();
    if (!list || index < 0) return;
    const rowTop = index * ROW_STEP;
    const rowBottom = rowTop + ROW_HEIGHT;
    const viewBottom = list.scrollTop + list.clientHeight;
    if (rowTop >= list.scrollTop && rowBottom <= viewBottom) return;

    const top = rowTop < list.scrollTop ? rowTop : rowBottom - list.clientHeight;
    if (index < range.value.start || index >= range.value.end) {
      list.scrollTo({ top, behavior: 'instant' });
      measure();
    } else {
      scrollTo(list, top);
    }
  }, { flush: 'post' });

  return { visibleArtists, listStyle, measure };
}
