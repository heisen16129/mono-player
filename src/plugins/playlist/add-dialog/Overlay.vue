<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
defineOptions({ inheritAttrs: false });
import { shallowRef, onScopeDispose } from 'vue';
import View from './components/AddToPlaylistDialog.vue';
import type { AppPlaylistDialogsService } from '../../../types/appDialogs';
import { usePlayerStore } from '../../../stores/player';
import { useAddToPlaylistActions } from './useActions';
import type { UserPlaylist } from '../../../types/music';
const props = defineProps<{ service: AppPlaylistDialogsService }>();
const player = usePlayerStore();
const { add, create } = useAddToPlaylistActions(props.service);
const state = shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(() => { state.value = props.service.getSnapshot(); }));
const tracksForPlaylist = (playlist: UserPlaylist) => playlist.tracks ?? [];
</script>
<template>
  <View v-if="state.addToPlaylistTrack" :locale="readSetting('locale')" :playlists="player.playlists" :track="state.addToPlaylistTrack" :tracks-for-playlist="tracksForPlaylist" @close="service.closeAdd()" @create-playlist="create" @add-track="add" />
</template>
