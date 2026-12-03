<script setup lang="ts">
import type { Track } from '../../../types/music';
import type { TrackTableController } from '../../track-table/types/trackTable';
import CollectionHeroActions from './CollectionHeroActions.vue';
import CollectionHeroText from './CollectionHeroText.vue';
import { SlotOutlet } from '../../ui-slots/renderer';

defineProps<{
  canLocate: boolean;
  canPlay: boolean;
  controller?: TrackTableController | null;
  pageKey?: string;
  coverEntry: string;
  playlistId: string | null;
  coverUrl?: string | null;
  date: string;
  locateLabel: string;
  playLabel: string;
  subtitle: string;
  title: string;
  tracks: Track[];
}>();

const emit = defineEmits<{
  locate: [];
}>();

</script>

<template>
  <section class="collection-hero">
    <div class="collection-hero-cover"><SlotOutlet name="workspace.hero.cover" :entry-key="coverEntry" :slot-props="{ tracks, coverUrl, playlistId }" /></div>
    <div class="collection-hero-copy">
      <CollectionHeroText :date="date" :subtitle="subtitle" :title="title" />
      <CollectionHeroActions
        :controller="controller"
        :can-locate="canLocate"
        :can-play="canPlay"
        :locate-label="locateLabel"
        :play-label="playLabel"
        @locate="emit('locate')"
        :tracks="tracks"
        :page-key="pageKey"
      />
    </div>
  </section>
</template>

<style scoped>
@import './collectionHeroLayout.css';
.collection-hero { align-items: center; }
.collection-hero-cover :deep(.folder-cover) { border-radius: 7px; }
.collection-hero-cover :deep(.folder-cover:not(.has-cover-image)) { transform: translateY(6px); }
.collection-hero-copy { display: grid; align-content: center; justify-items: start; }
</style>
