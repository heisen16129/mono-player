<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue';
import { useNavigationState } from '../navigation/useState';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
import { useSlotOutlet } from '../ui-slots/renderer';
const ctx = usePluginContext();
const LibraryContentLayout = ctx['mono.library-content-layout'].component;
const ColumnSlot = useSlotOutlet();
const { activeFolderPath, activeLibraryFilter, activeView } = useNavigationState();
const libraryState = ctx['mono.library-home-ui.state'];
const showAlbums = ref(libraryState.getAlbums());
onScopeDispose(libraryState.subscribe(() => { showAlbums.value = libraryState.getAlbums(); }));
watch(() => [activeFolderPath.value, activeLibraryFilter.value, activeView.value], () => { showAlbums.value = false; });
</script>

<template>
  <ColumnSlot
    v-if="showAlbums && !$slots.detail"
    name="library.albums"
  />
  <LibraryContentLayout v-else>
    <template #panel>
      <ColumnSlot name="library.navigation"
      />
    </template>
    <template #detail>
      <slot name="detail">
        <ColumnSlot name="library.content"
          :entry-key="activeLibraryFilter === 'recentAdded' ? 'page.recent-added' : activeLibraryFilter === 'recentPlayed' ? 'page.recent-played' : 'page.all-songs'"
        />
      </slot>
    </template>
  </LibraryContentLayout>
</template>


