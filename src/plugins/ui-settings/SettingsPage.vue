<script setup lang="ts">
import { onScopeDispose, shallowRef, watch } from 'vue';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import SettingsDrawer from './SettingsDrawer.vue';
import type { SettingsTabsService } from './model';

const props = defineProps<{ navigation: NavigationService; tabs: SettingsTabsService }>();
const snapshot = shallowRef(props.navigation.getSnapshot());
const stop = watch(() => props.navigation, (navigation, _previous, cleanup) => {
  snapshot.value = navigation.getSnapshot();
  cleanup(navigation.subscribe(() => { snapshot.value = navigation.getSnapshot(); }));
}, { immediate: true, flush: 'sync' });
onScopeDispose(stop);
</script>

<template>
  <SettingsDrawer :tabs="tabs" :open="snapshot.isSettingsOpen" @close="navigation.update({ isSettingsOpen: false })" />
</template>
