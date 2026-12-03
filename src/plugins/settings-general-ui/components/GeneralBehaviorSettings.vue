<script setup lang="ts">
import type { Locale } from '../../ui-language/types/locale';
import type { PlayerSettings } from '../../../types/music';
import GeneralCloseActionSetting from './GeneralCloseActionSetting.vue';

defineProps<{
  closeAction: PlayerSettings['closeAction'];
  locale: Locale;
}>();

const emit = defineEmits<{
  setCloseAction: [action: PlayerSettings['closeAction']];
}>();
</script>

<template>
  <GeneralCloseActionSetting
    :close-action="closeAction"
    :locale="locale"
    @set-close-action="emit('setCloseAction', $event)"
  />

</template>
