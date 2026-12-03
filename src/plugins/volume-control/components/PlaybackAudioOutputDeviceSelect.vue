<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import SettingsOptionSelect from '../../../components/settings/SettingsOptionSelect.vue';
const props = defineProps<{
  devices: { id: string; name: string; isDefault: boolean }[];
  locale: import('../../ui-language/types/locale').Locale;
  value: string;
}>();
const emit = defineEmits<{ change: [value: string] }>();
const options = computed(() => [
  { id: '', name: settingsText('system.default'), isDefault: false },
  ...props.devices,
]);
</script>

<template>
  <SettingsOptionSelect :options="options" :locale="locale" :value="value" :label="settingsText('output.devices')" @change="emit('change', $event)">
    <slot />
  </SettingsOptionSelect>
</template>