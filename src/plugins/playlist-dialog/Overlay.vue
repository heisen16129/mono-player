<script setup lang="ts">
defineOptions({ inheritAttrs: false });
import { shallowRef, onScopeDispose } from 'vue';
import View from './components/PlaylistDialog.vue';
import type { AppPlaylistDialogsService } from '../../types/appDialogs';
import { usePlayerStore } from '../../stores/player';
import { usePlaylistDialogActions } from './useActions';
const props = defineProps<{ service: AppPlaylistDialogsService }>();
const player = usePlayerStore();
const { confirm, chooseCover } = usePlaylistDialogActions(props.service);
const state = shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(() => { state.value = props.service.getSnapshot(); }));
</script>
<template>
  <View v-if="state.isPlaylistDialogOpen" :name="state.newPlaylistName" :cover="state.newPlaylistCover" :editing="Boolean(state.editingPlaylistId)" :locale="player.settings.locale" @choose-cover="chooseCover" @clear-cover="service.updateDraft({newPlaylistCover:null})" @update:name="service.updateDraft({newPlaylistName:$event})" @close="service.closeCreate()" @confirm="confirm" />
</template>
