<script setup lang="ts">
import AppOnlineToast from './AppOnlineToast.vue';
import { onScopeDispose, shallowRef, watch } from 'vue';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ notifications: NotificationsService }>();
const snapshot = shallowRef(props.notifications.getSnapshot());
const stop = watch(() => props.notifications, (service, _previous, cleanup) => {
  snapshot.value = service.getSnapshot();
  cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
}, { immediate: true, flush: 'sync' });
onScopeDispose(stop);
</script>

<template>
  <AppOnlineToast :message="snapshot.message" :variant="snapshot.variant" @close="notifications.close()" />
</template>
