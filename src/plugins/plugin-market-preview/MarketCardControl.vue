<script setup lang="ts">
import { computed, type Ref } from 'vue';
import PluginEnableSwitch from '../plugin-manager-ui/components/PluginEnableSwitch.vue';
import { settingsText } from '../ui-language/settingsText';
import { useNotifications } from '../notifications/composables/useNotifications';

const props = defineProps<{ control: { enabled: Ref<boolean>; toggle(): void } }>();
const enabled = computed(() => props.control.enabled.value);
const { notify } = useNotifications();
function toggle() {
  try { props.control.toggle(); }
  catch { notify(settingsText('plugin.config.save.error')); }
}
</script>

<template>
  <PluginEnableSwitch :name="settingsText('ui.plugins.market')" :enabled="enabled" :disabled="false" @toggle="toggle" />
</template>
