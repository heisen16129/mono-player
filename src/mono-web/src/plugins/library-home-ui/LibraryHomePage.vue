<script setup lang="ts">
import ReplacementOutlet from '../ui-slots/ReplacementOutlet';
import { usePageSlotOutlet } from '../ui-slots/PageSlotOutlet';
import { onScopeDispose, ref, watch } from 'vue';
import { useNavigationState } from '../navigation/useState';
import type {} from '../library-content-layout';
import { usePluginContext } from '../remote-client/vue';
import { useSlotOutlet } from '../ui-slots/renderer';
const ctx = usePluginContext();
const LibraryContentLayout = ctx['mono.library-content-layout'].component;
const ColumnSlot = useSlotOutlet();
const pages = ctx['mono.pages'];
const DetailPage = usePageSlotOutlet(pages, 'library.content');
const { activeFolderPath, activeLibraryFilter, activeView } = useNavigationState();
const libraryState = ctx['mono.library-home-ui.state'];
const showAlbums = ref(libraryState.getAlbums());
onScopeDispose(libraryState.subscribe(() => { showAlbums.value = libraryState.getAlbums(); }));
watch(() => [activeFolderPath.value, activeLibraryFilter.value, activeView.value], () => { showAlbums.value = false; });
</script>

<template>
  <ReplacementOutlet v-if="showAlbums && !$slots.detail" :pages="pages" address="page.albums">
    <ColumnSlot name="library.albums" />
  </ReplacementOutlet>
  <LibraryContentLayout v-else>
    <template #panel>
      <ColumnSlot name="library.navigation"
      />
    </template>
    <template #detail>
      <slot name="detail">
        <DetailPage
          :entry-key="activeLibraryFilter === 'recentAdded' ? 'page.recent-added' : activeLibraryFilter === 'recentPlayed' ? 'page.recent-played' : activeFolderPath ? 'page.folder' : 'page.all-songs'"
        />
      </slot>
    </template>
  </LibraryContentLayout>
</template>


