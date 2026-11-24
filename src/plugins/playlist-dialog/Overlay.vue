<script setup lang="ts">
import { shallowRef,onScopeDispose } from 'vue';
import View from './components/PlaylistDialog.vue';
import type { AppPlaylistDialogsService,AppDialogsHostProps,AppDialogsHostListeners } from '../../types/appDialogs';
const props=defineProps<{service:AppPlaylistDialogsService;dialogs:{props:AppDialogsHostProps;listeners:AppDialogsHostListeners}}>();
const state=shallowRef(props.service.getSnapshot());
onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
</script>
<template><View v-if="state.isPlaylistDialogOpen" :name="state.newPlaylistName" :cover="state.newPlaylistCover" :editing="Boolean(state.editingPlaylistId)" :locale="dialogs.props.locale" @choose-cover="dialogs.listeners.onChoosePlaylistCover()" @clear-cover="service.updateDraft({newPlaylistCover:null})" @update:name="service.updateDraft({newPlaylistName:$event})" @close="service.closeCreate()" @confirm="dialogs.listeners.onConfirmCreatePlaylist()" /></template>
