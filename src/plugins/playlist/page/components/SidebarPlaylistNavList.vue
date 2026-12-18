<script setup lang="ts">
import { usePluginContext } from '../../../remote-client/vue';
import type {} from '../../context-menu';
import type {} from '../../../track-context-menu';
const ctx = usePluginContext();
import { onScopeDispose, shallowRef, watch } from 'vue';
import { getErrorMessage } from '../../../../utils/error';
import { useScrollingState } from '../../../../composables/useScrollingState';
import type { SidebarPlaylistNavListEmits, SidebarPlaylistNavListProps } from '../types/sidebar';
import type { UserPlaylist } from '../../../../types/music';
import SidebarPlaylistNavItem from './SidebarPlaylistNavItem.vue';

const props = defineProps<SidebarPlaylistNavListProps>();

const emit = defineEmits<SidebarPlaylistNavListEmits>();
const summaries = shallowRef<UserPlaylist[]>([]);
const error = shallowRef('');
let request = 0;
onScopeDispose(() => { request++; });
watch(() => props.playlists, async () => {
  const version = ++request;
  try {
    const result = await ctx['mono.playlist'].playlistSummaries();
    if (version === request) { summaries.value = result; error.value = ''; }
  } catch (cause) {
    if (version === request) error.value = getErrorMessage(cause);
  }
}, { immediate: true });

const { isScrolling: isPlaylistListScrolling, showScrolling: showPlaylistListScrolling } = useScrollingState();

function handlePlaylistListScroll() {
  showPlaylistListScrolling();
}

function openPlaylistMenu(playlist: UserPlaylist, x: number, y: number) {
  ctx.get('mono.track-context-menu')?.close();
  ctx['mono.playlist'].menu.open({ playlist, x, y });
}
</script>

<template>
  <div
    class="playlist-nav-list sidebar-transient-scrollbar"
    :class="{ 'is-collapsed': collapsed, 'is-scrolling': isPlaylistListScrolling }"
    @scroll="handlePlaylistListScroll"
  >
    <small v-if="error" role="alert">{{ error }}</small>
    <SidebarPlaylistNavItem
      v-for="playlist in summaries"
      :key="playlist.id"
      :active="activePlaylistId === playlist.id"
      :collapsed="collapsed"
      :playlist="playlist"
      @open-playlist="emit('openPlaylist', $event)"
      @open-playlist-menu="openPlaylistMenu"
    />
  </div>
</template>

<style scoped>
.playlist-nav-list {
  display: grid;
  align-content: start;
  gap: 3px;
  flex: 1 1 auto;
  min-height: 0;
  margin-right: -10px;
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 10px;
}

</style>
