<script setup lang="ts">
import type { Track } from '../../../types/music';
import CollectionHeroActions from './CollectionHeroActions.vue';
import CollectionHeroText from './CollectionHeroText.vue';
import type {} from '../../folder-cover';
import { usePluginContext } from '../../remote-client/vue';
const FolderCover = usePluginContext()['mono.folder-cover'].component;

const props = defineProps<{
  canLocate: boolean;
  canPlay: boolean;
  canChangeCover?: boolean;
  coverUrl?: string | null;
  date: string;
  locateLabel: string;
  playLabel: string;
  subtitle: string;
  title: string;
  tracks: Track[];
}>();

const emit = defineEmits<{
  changeCover: [];
  locate: [];
  play: [];
}>();

function handleCoverContextMenu() {
  if (!props.canChangeCover) return;
  emit('changeCover');
}
</script>

<template>
  <section class="collection-hero">
    <FolderCover high-resolution class="collection-hero-cover" :cover-url="coverUrl" :tracks="tracks" tone="night" @contextmenu.prevent="handleCoverContextMenu" />
    <div class="collection-hero-copy">
      <CollectionHeroText :date="date" :subtitle="subtitle" :title="title" />
      <CollectionHeroActions
        :can-locate="canLocate"
        :can-play="canPlay"
        :locate-label="locateLabel"
        :play-label="playLabel"
        @locate="emit('locate')"
        @play="emit('play')"
      />
    </div>
  </section>
</template>

<style scoped>
@import './collectionHeroLayout.css';
.collection-hero { align-items: center; }
.collection-hero-cover.folder-cover { border-radius: 7px; }
.collection-hero-cover.folder-cover:not(.has-cover-image) { transform: translateY(6px); }
.collection-hero-copy { display: grid; align-content: center; justify-items: start; }
</style>
