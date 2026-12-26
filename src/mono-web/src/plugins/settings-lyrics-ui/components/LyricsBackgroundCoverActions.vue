<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { isRemoteTrack } from '../../playback/utils/playback';
import { usePluginContext } from '../../remote-client/vue';
import { SlotOutlet, useSlotAvailable } from '../../ui-slots/renderer';
import type { Track } from '../../../types/music';
import type {} from '../../cover-editor';

defineProps<{ coverUrl: string }>();
const player = usePlayerStore();
const ctx = usePluginContext();
const searchSlot = 'settings.lyrics.cover-search';
const searchAvailable = useSlotAvailable(searchSlot);
const searchTrack = shallowRef<Track | null>(null);
const editor = computed(() => ctx.get('mono.change-cover.dialog.state'));
const editableTrack = computed(() => {
  const track = player.currentTrack;
  return track && !isRemoteTrack(track) && editor.value ? track : null;
});

function applySearch(image: string) {
  const track = searchTrack.value;
  searchTrack.value = null;
  if (track && editableTrack.value?.id === track.id) editor.value?.openCover(track, image);
}

function cropCover(image: string) {
  if (editableTrack.value && image) editor.value?.openCover(editableTrack.value, image);
}
</script>

<template>
  <div class="cover-actions">
    <button type="button" :disabled="!editableTrack || !searchAvailable" @click="searchTrack = editableTrack">搜索封面</button>
    <button type="button" :disabled="!editableTrack || !coverUrl" @click="cropCover(coverUrl)">裁切</button>
  </div>
  <SlotOutlet
    v-if="searchTrack && searchAvailable"
    :name="searchSlot"
    :initial-query="[searchTrack.title, ...searchTrack.artist].join(' ')"
    @close="searchTrack = null"
    @select="applySearch"
  />
</template>

<style scoped>
.cover-actions { display: flex; flex-wrap: wrap; gap: 5px; }
button { min-height: 28px; border: 1px solid var(--smw-border); border-radius: 7px; padding: 0 var(--background-action-padding, 6px); background: var(--smw-bg-input); color: var(--smw-text-primary); font: var(--smw-font-control);  white-space: nowrap; cursor: pointer; }
button:disabled { opacity: .45; cursor: default; }
</style>
