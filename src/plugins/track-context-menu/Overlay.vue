<script setup lang="ts">
import { shallowRef,computed,onScopeDispose } from 'vue';
import View from './Menu.vue';
import type { MenuService } from './model';
import { usePlayerStore } from '../../stores/player';
const props=defineProps<{service:MenuService}>();
const player = usePlayerStore();
const state=shallowRef(props.service.getSnapshot());onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
const view=computed(()=>state.value ? {menu:state.value,locale:player.settings.locale} : null);
</script>
<template><View v-if="view" v-bind="view" /></template>
