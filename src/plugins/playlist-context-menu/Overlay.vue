<script setup lang="ts">
import { shallowRef,computed,onScopeDispose } from 'vue';
import View from './Menu.vue';
import type { MenuService } from './model';
import type { AppContextMenuBindings } from '../../types/appContextMenus';
const props=defineProps<{service:MenuService;menus:AppContextMenuBindings}>();
const state=shallowRef(props.service.getSnapshot());onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
const view=computed(()=>{const value=state.value;return value?{menu:value,locale:props.menus.playlist.locale()}:null;});
</script>
<template><View v-if="view" v-bind="{...view,...menus.playlist.listeners}" /></template>
