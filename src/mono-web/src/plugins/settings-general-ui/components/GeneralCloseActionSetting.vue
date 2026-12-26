<script setup lang="ts">
import { useId } from 'vue';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { PlayerSettings } from '../../../types/music';

defineProps<{
  closeAction: PlayerSettings['closeAction'];
  locale: Locale;
}>();
const group = useId();

const emit = defineEmits<{
  setCloseAction: [action: PlayerSettings['closeAction']];
}>();
</script>

<template>
  <section class="general-card">
    <h3 :id="group" class="general-heading">{{ t(locale, 'closeAction') }}</h3>
    <div class="general-card-body">
      <div class="general-segments" role="group" :aria-labelledby="group">
        <label class="general-segment">
          <input type="radio" :name="group" :checked="closeAction === 'exit'" @change="emit('setCloseAction', 'exit')" />
          {{ t(locale, 'exitApp') }}
        </label>
        <label class="general-segment">
          <input type="radio" :name="group" :checked="closeAction === 'tray'" @change="emit('setCloseAction', 'tray')" />
          {{ t(locale, 'minimizeToTray') }}
        </label>
      </div>
    </div>
  </section>
</template>
