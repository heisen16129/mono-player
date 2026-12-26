<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { provideTrackLinks } from '../composables/useTrackLinks';
provideTrackLinks();
import { useTrackTableActiveRow } from '../composables/useTrackTableActiveRow';
import { useTrackTableInteractions } from '../composables/useTrackTableInteractions';
import { useTrackTableLabels } from '../composables/useTrackTableLabels';
import { useTrackTableVirtualScroll } from '../composables/useTrackTableVirtualScroll';
import { useTrackTableActions } from '../composables/useTrackTableActions';
import { computed } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import { useTrackTableRowBindings } from '../composables/useTrackTableRowBindings';
import { useTrackTableRowState } from '../composables/useTrackTableRowState';
import { useTrackTableStyle } from '../composables/useTrackTableStyle';
import { useScrollingState } from '../../../composables/useScrollingState';
import { usePlayerStore } from '../../../stores/player';
import type {
  TrackTableProps,
  TrackTableSlots,
} from '../types/trackTable';
import { SlotOutlet } from '../../ui-slots/renderer';
import TrackTableHeader from './TrackTableHeader.vue';
import TrackTableRow from './TrackTableRow.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<TrackTableProps>(), {
  showFavoriteAction: true,
});

defineSlots<TrackTableSlots>();


const player = usePlayerStore();
const showTrackNumbers = usePluginContext()['mono.track-table'].numbers.show;
const { isScrolling, showScrolling } = useScrollingState();
const { isActiveRow } = useTrackTableActiveRow({
  activeTrack: () => props.activeTrack,
  trackKey: () => props.trackKey,
});
const { trackTableStyle } = useTrackTableStyle({
  extraColumns: () => props.extraColumns,
  hideActionsColumn: () => props.hideActionsColumn,
});
const {
  albumLabel,
  artistLabel,
  localMusicLabel,
  titleLabel,
  toggleFavoriteLabel,
  unknownArtistLabel,
} = useTrackTableLabels({
  locale: () => readSetting('locale'),
});
const rowHeight = computed(() => props.wide || readSetting('showTrackCovers') ? 44 : 40);
const {
  setRowsElement, scrollToTrack, visibleTracks, startIndex, paddingTop, paddingBottom,
} = useTrackTableVirtualScroll({
  rowHeight,
  tracks: () => props.tracks,
});
const { playTrack, playAll, locateCurrentTrack, getActionState } = useTrackTableActions(() => props.tracks, scrollToTrack, () => props.queueOrigin);
const {
  isFavoriteTrack,
} = useTrackTableRowState({
  favoriteTrackIds: () => props.favoriteTrackIds,
  isFavoriteTrack: () => props.isFavoriteTrack ?? player.isFavorite,
});
const {
  handleTrackClick,
  handleTrackContextMenu,
  menuRequest,
} = useTrackTableInteractions({
  enableContextMenu: () => props.enableContextMenu,
  playTrack,
  menuContext:()=>props.menuContext??'tracks',
});

const {
  getTrackTableRowProps,
  trackTableHeaderProps,
  trackTableRowListeners,
} = useTrackTableRowBindings({
  albumLabel,
  artistLabel,
  handleTrackClick,
  handleTrackContextMenu,
  isActiveRow,
  isFavoriteTrack,
  localMusicLabel,
  props,
  showTrackCovers: () => readSetting('showTrackCovers'),
  showTrackNumbers: () => showTrackNumbers.value,
  titleLabel,
  toggleFavoriteLabel,
  unknownArtistLabel,
});

defineExpose({
  getActionState,
  playAll,
  locateCurrentTrack,
});

</script>

<template>
  <SlotOutlet v-if="menuRequest" name="track-table.context-menu" :slot-props="{request:menuRequest}" />
  <section
    v-bind="$attrs"
    class="track-table"
    :class="{
      'track-table-wide': wide,
      'track-table-recent': recent,
      'track-table-number-column': showTrackNumbers,
      'track-table-cover-column': readSetting('showTrackCovers'),
      'track-table-has-extra': Boolean(extraColumns),
      'track-table-hide-actions': hideActionsColumn,
      'track-table-scrollable': scrollable,
      [`track-table-highlight-${highlightClass}`]: Boolean(highlightClass),
    }"
    :style="{ ...trackTableStyle, '--track-row-height': `${rowHeight}px` }"
    :aria-label="label"
  >
    <div class="track-head-viewport" :class="{ 'transient-scrollbar': scrollable }">
      <TrackTableHeader v-bind="trackTableHeaderProps">
        <template #extraHead>
          <slot name="extraHead"></slot>
        </template>
      </TrackTableHeader>
    </div>

    <div class="track-rows-viewport"
      :class="{ 'transient-scrollbar': scrollable, 'is-scrolling': scrollable && isScrolling }"
      @scroll="scrollable && showScrolling()">
      <div :ref="setRowsElement" class="track-rows" :style="{ paddingTop: `${paddingTop}px`, paddingBottom: `${paddingBottom}px` }">
        <TrackTableRow
          v-for="(track, index) in visibleTracks"
          :key="track.id"
          v-bind="{ ...getTrackTableRowProps(track, startIndex + index), ...trackTableRowListeners }"
        >
          <template #extraCells="{ track: slotTrack, index: slotIndex }">
            <slot name="extraCells" :track="slotTrack" :index="slotIndex"></slot>
          </template>
        </TrackTableRow>
      </div>
    </div>
  </section>
</template>

<style scoped>
.track-table {
  display: grid;
  align-content: start;
  padding: 0;
}

.track-table-scrollable {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  align-content: stretch;
  overflow: hidden;
}

.track-head-viewport, .track-rows-viewport {
  display: contents;
}

/* The rows are clipped by their own scroll viewport. The header can stay
 * transparent without relying on an opaque background to cover the rows. */
.track-table-scrollable > :is(.track-head-viewport, .track-rows-viewport) {
  display: block;
  min-width: 0;
  min-height: 0;
  scrollbar-gutter: stable;
}

.track-table-scrollable > .track-head-viewport {
  overflow: hidden;
}

.track-table-scrollable .track-head {
  position: static;
  box-shadow: none;
}

.track-table-scrollable > .track-rows-viewport {
  overflow-x: hidden;
  overflow-y: auto;
}

.track-rows {
  display: grid;
  align-content: start;
  min-width: 0;
  overflow-anchor: none;
}

.track-rows :deep(.track-row) {
  height: var(--track-row-height);
}

.track-table-wide:not(.track-table-scrollable),
.track-table-wide.track-table-scrollable > .track-rows-viewport {
  padding: 0 0 24px;
}

.track-head,
.track-row {
  display: grid;
  grid-template-columns: minmax(150px, 1.35fr) minmax(96px, 0.85fr) minmax(108px, 0.9fr) 76px 52px;
  align-items: center;
  min-height: 40px;
  padding: 0 12px;
  text-align: left;
}

.track-table-number-column .track-head,
.track-table-number-column .track-row {
  grid-template-columns: 42px minmax(150px, 1.35fr) minmax(96px, 0.85fr) minmax(108px, 0.9fr) 76px 52px;
}

.track-table-wide .track-head,
.track-table-wide .track-row {
  grid-template-columns: minmax(170px, 1.25fr) minmax(104px, 0.85fr) minmax(112px, 0.9fr) 78px 54px;
  min-height: 44px;
  padding: 0 12px;
}

.track-table-wide.track-table-number-column .track-head,
.track-table-wide.track-table-number-column .track-row {
  grid-template-columns: 46px minmax(170px, 1.25fr) minmax(104px, 0.85fr) minmax(112px, 0.9fr) 78px 54px;
}

.track-table-has-extra .track-head,
.track-table-has-extra .track-row {
  grid-template-columns: minmax(150px, 1.35fr) minmax(96px, 0.85fr) minmax(108px, 0.9fr) 76px var(--track-extra-columns) var(--track-actions-column);
}

.track-table-has-extra.track-table-number-column .track-head,
.track-table-has-extra.track-table-number-column .track-row {
  grid-template-columns: 42px minmax(150px, 1.35fr) minmax(96px, 0.85fr) minmax(108px, 0.9fr) 76px var(--track-extra-columns) var(--track-actions-column);
}

.track-table-wide.track-table-has-extra .track-head,
.track-table-wide.track-table-has-extra .track-row {
  grid-template-columns: minmax(170px, 1.25fr) minmax(104px, 0.85fr) minmax(112px, 0.9fr) 78px var(--track-extra-columns) var(--track-actions-column);
}

.track-table-wide.track-table-has-extra.track-table-number-column .track-head,
.track-table-wide.track-table-has-extra.track-table-number-column .track-row {
  grid-template-columns: 46px minmax(170px, 1.25fr) minmax(104px, 0.85fr) minmax(112px, 0.9fr) 78px var(--track-extra-columns) var(--track-actions-column);
}

.track-table-wide .track-head {
  border-radius: 0;
  color: var(--smw-text-primary);
  font-weight: var(--smw-font-weight-semibold);
}

.track-table-wide .track-row:hover {
  background: color-mix(in srgb, var(--smw-bg-hover) 72%, transparent);
  box-shadow: none;
}

.track-table-wide .track-row.selected,
.track-table-wide .track-row.selected:hover {
  background: var(--smw-bg-selected);
  box-shadow: inset 0 0 0 1px var(--smw-border);
}

.track-table-recent .track-row.selected {
  background: var(--smw-bg-selected);
  box-shadow: inset 0 0 0 1px var(--smw-border);
}

.track-table-recent .track-row.selected:hover {
  background: var(--smw-bg-selected);
}

.track-table-highlight-is-context-open .track-row.is-context-open {
  background: var(--smw-bg-selected);
}

.track-table :deep(.track-row > span:not(.track-title)) {
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-table :deep(.track-row > .track-artist-link) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  max-width: 100%;
  color: var(--smw-text-secondary);
  cursor: pointer;
  text-decoration: none;
}

.track-table :deep(.track-row > .track-artist-link:hover) {
  color: var(--smw-button-primary);
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--smw-button-primary) 64%, transparent);
  text-underline-offset: 4px;
}

.track-table :deep(.track-row > .track-artist-link:focus-visible) {
  border-radius: 4px;
  outline: 2px solid color-mix(in srgb, var(--smw-button-primary) 42%, transparent);
  outline-offset: 3px;
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--smw-button-primary) 64%, transparent);
  text-underline-offset: 4px;
}

.track-table :deep(.track-row > .track-actions) {
  color: var(--smw-text-secondary);
}

.track-table :deep(.track-row > span:last-child),
.track-table :deep(.track-head > span:last-child) {
  display: flex;
  align-items: center;
  justify-content: center;
}

.track-table :deep(.track-title) {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  color: var(--smw-text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-table :deep(.track-title-text) {
  display: inline-block;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-table-cover-column .track-row {
  min-height: 44px;
}

.track-table-cover-column :deep(.track-title) {
  gap: 8px;
}

@media (max-width: 1100px) {
  .track-head,
  .track-row {
    grid-template-columns: minmax(160px, 1.3fr) minmax(110px, 0.7fr) minmax(110px, 0.7fr) 72px 38px;
  }

  .track-table-number-column .track-head,
  .track-table-number-column .track-row {
    grid-template-columns: 38px minmax(160px, 1.3fr) minmax(110px, 0.7fr) minmax(110px, 0.7fr) 72px 38px;
  }

  .track-table-has-extra .track-head,
  .track-table-has-extra .track-row {
    grid-template-columns: minmax(160px, 1.3fr) minmax(110px, 0.7fr) minmax(110px, 0.7fr) 72px var(--track-extra-columns) var(--track-actions-column);
  }

  .track-table-has-extra.track-table-number-column .track-head,
  .track-table-has-extra.track-table-number-column .track-row {
    grid-template-columns: 38px minmax(160px, 1.3fr) minmax(110px, 0.7fr) minmax(110px, 0.7fr) 72px var(--track-extra-columns) var(--track-actions-column);
  }

}

@media (max-width: 820px) {
  .track-head,
  .track-row {
    grid-template-columns: minmax(150px, 1fr) 70px;
  }

  .track-table-number-column .track-head,
  .track-table-number-column .track-row {
    grid-template-columns: 34px minmax(150px, 1fr) 70px;
  }

  .track-table-has-extra .track-head,
  .track-table-has-extra .track-row {
    grid-template-columns: minmax(150px, 1fr) 70px var(--track-extra-columns) var(--track-actions-column);
  }

  .track-table-has-extra.track-table-number-column .track-head,
  .track-table-has-extra.track-table-number-column .track-row {
    grid-template-columns: 34px minmax(150px, 1fr) 70px var(--track-extra-columns) var(--track-actions-column);
  }

  .track-table :deep(.track-head span:nth-child(3)),
  .track-table :deep(.track-head span:nth-child(4)),
  .track-table :deep(.track-head span:nth-child(6)),
  .track-table :deep(.track-row span:nth-child(3)),
  .track-table :deep(.track-row span:nth-child(4)),
  .track-table :deep(.track-row span:nth-child(6)) {
    display: none;
  }
}
</style>
