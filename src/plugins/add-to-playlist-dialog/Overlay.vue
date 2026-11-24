<script setup lang="ts">
import {usePluginContext} from '../remote-client/vue';
const ctx=usePluginContext();
import { shallowRef,onScopeDispose } from 'vue';
import View from './components/AddToPlaylistDialog.vue';
import type { AppPlaylistDialogsService,AppDialogsHostProps,AppDialogsHostListeners } from '../../types/appDialogs';
const props=defineProps<{service:AppPlaylistDialogsService;dialogs:{props:AppDialogsHostProps;listeners:AppDialogsHostListeners}}>();
const state=shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
</script>
<template><View v-if="state.addToPlaylistTrack" :locale="dialogs.props.locale" :playlists="dialogs.props.playlists" :track="state.addToPlaylistTrack!" :tracks-for-playlist="dialogs.props.tracksForPlaylist" @close="service.closeAdd()" @create-playlist="ctx.emit('mono/playlist/create-requested')" @add-track="dialogs.listeners.onAddTrackToPlaylist" /></template>
