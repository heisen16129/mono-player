<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
defineOptions({ inheritAttrs: false });
import { shallowRef, onScopeDispose, watch } from 'vue';
import { usePluginContext } from '../../remote-client/vue';
import { getErrorMessage } from '../../../utils/error';
import type {} from '../service';
import View from './components/AddToPlaylistDialog.vue';
import type { AppPlaylistDialogsService } from '../../../types/appDialogs';
import { usePlayerStore } from '../../../stores/player';
import { useAddToPlaylistActions } from './useActions';
import type { UserPlaylist } from '../../../types/music';
const props = defineProps<{ service: AppPlaylistDialogsService }>();
const player = usePlayerStore();
const ctx = usePluginContext();
const { add, create } = useAddToPlaylistActions(props.service);
const state = shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(() => { state.value = props.service.getSnapshot(); }));
watch(() => state.value.addToPlaylistTrack, track => {
  if (track) void ctx.get('mono.playlist')?.playlists().catch(error => { player.error = getErrorMessage(error); });
}, { immediate: true });
const tracksForPlaylist = (playlist: UserPlaylist) => playlist.tracks ?? [];
</script>
<template>
  <View v-if="state.addToPlaylistTrack" :locale="readSetting('locale')" :playlists="player.playlists" :track="state.addToPlaylistTrack" :tracks-for-playlist="tracksForPlaylist" @close="service.closeAdd()" @create-playlist="create" @add-track="add" />
</template>
