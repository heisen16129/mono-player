<script setup lang="ts">
import { computed } from 'vue';
import type {} from './index';
import { SlotOutlet } from '../ui-slots/renderer';
import { usePlaybackTrack } from '../playback/useTrack';
import { useLyricsViewVisibility } from '../lyrics-page-ui/composables/useLyricsViewVisibility';
import { usePluginService } from '../remote-client/useService';
import type {} from '../lyrics-page-ui';
import PlaybackOptionMenu from '../ui-slots/components/PlaybackOptionMenu.vue';
import { lyricTrackKey, selectLyricFormat } from './formatSelection';
import { usePlaybackLyricFormat } from './useFormat';
const { activeTrack: track } = usePlaybackTrack();
const service = usePluginService('mono.lyrics-search');
const hasAssociation = computed(() => Boolean(track.value?.associatedLyrics?.lyrics.length));
function closeAssociation() { if (track.value) service.value?.associate(track.value, null, null); }
const lyrics = computed(() => track.value?.associatedLyrics ??
  (track.value?.lyrics?.providerId ? track.value.lyrics : null));
const { playbackLyricFormat: lyricFormat, playbackLyricFormats: lyricFormats } = usePlaybackLyricFormat({
  activeTrack: track, playbackLyricMetadata: lyrics, lyricsTrackKey: lyricTrackKey,
});
const { isLyricsOpen } = useLyricsViewVisibility(usePluginService('mono.lyrics-page-ui.presentation'));
const showLyricFormat = computed(() => isLyricsOpen.value && Boolean(lyrics.value?.lyrics.length));
const items = computed(() => lyricFormats.value.map(format => ({ id: format, label: format })));
</script>
<template>
  <PlaybackOptionMenu v-if="showLyricFormat && (items.length > 1 || hasAssociation)" :active-value="lyricFormat" :button-label="lyricFormat ?? ''" :items="items" menu-label="歌词格式" :trigger-label="`歌词格式：${lyricFormat ?? ''}`" @select="selectLyricFormat(track, $event)">
    <template #item-actions="{ item }">
      <SlotOutlet name="lyrics.format.actions" :slot-props="{ track, format: item.id }" />
    </template>
    <template #footer>
      <SlotOutlet name="lyrics.format.footer" :slot-props="{ track }" />
      <button v-if="hasAssociation" class="close-lyrics-association" type="button" role="menuitem"
        :disabled="!service" @click.stop="closeAssociation">
        关闭歌词关联
      </button>
    </template>
  </PlaybackOptionMenu>
</template>

<style scoped>
.close-lyrics-association {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  margin-top: 5px;
  padding: 8px;
  border: 0;
  border-radius: 0 0 6px 6px;
  background: transparent;
  color: var(--smw-text-secondary);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.close-lyrics-association::before {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--smw-border-soft);
  content: '';
  pointer-events: none;
}
.close-lyrics-association:hover,
.close-lyrics-association:focus-visible { color: var(--smw-text-primary); background: var(--smw-bg-hover); outline: none; }
</style>
