<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { shallowRef,computed,onScopeDispose } from 'vue';
import View from './Menu.vue';
import type { MenuService } from './model';
const props=defineProps<{service:MenuService}>();

const state=shallowRef(props.service.getSnapshot());onScopeDispose(props.service.subscribe(()=>{state.value=props.service.getSnapshot();}));
const view=computed(()=>state.value ? {menu:state.value,locale:readSetting('locale')} : null);
</script>
<template><View v-if="view" v-bind="view" /></template>
