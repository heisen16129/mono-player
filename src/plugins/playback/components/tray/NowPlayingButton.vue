<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { imageDisplaySource } from '../../../../platform/resources';

const props = defineProps<{
  artist: string;
  title: string;
  artwork: string | null;
}>();

const cover = computed(() => imageDisplaySource(props.artwork));
const coverFailed = ref(false);
watch(cover, () => { coverFailed.value = false; });

const emit = defineEmits<{
  show: [];
}>();
</script>

<template>
  <button class="tray-menu-now" type="button" @click="emit('show')">
    <span class="tray-menu-now-labels">
      <strong :title="title">{{ title }}</strong>
      <span :title="artist">{{ artist }}</span>
    </span>
    <img v-if="cover && !coverFailed" :key="cover" :src="cover" class="tray-menu-now-cover" alt="" @error="coverFailed = true" />
  </button>
</template>

<style scoped>
.tray-menu-now {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 7px;
  color: inherit;
  background: var(--smw-bg-selected);
  font: inherit;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
}

.tray-menu-now-labels {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 4px;
}

.tray-menu-now:has(.tray-menu-now-cover) {
  padding-block: 3px;
  padding-inline-end: 3px;
}

.tray-menu-now-labels strong,
.tray-menu-now-labels span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tray-menu-now strong {
  color: var(--smw-text-primary);
  font: var(--smw-font-nav);
}

.tray-menu-now-labels span {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.tray-menu-now-cover {
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: 5px;
  object-fit: cover;
}
</style>
