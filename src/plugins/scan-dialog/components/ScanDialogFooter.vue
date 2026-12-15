<script setup lang="ts">
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';

defineProps<{
  canceling: boolean;
  confirming: boolean;
  locale: Locale;
  progressText?: string;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();
</script>

<template>
  <footer class="scan-dialog-actions mono-dialog-actions">
    <p v-if="progressText" class="scan-progress">{{ progressText }}</p>
    <button v-if="confirming" class="secondary-button" type="button" :disabled="canceling" @click="emit('cancel')">
      {{ canceling ? t(locale, 'canceling') : t(locale, 'cancel') }}
    </button>
    <button class="confirm-button" type="button" :disabled="confirming" @click="emit('confirm')">
      {{ confirming ? t(locale, 'scanning') : t(locale, 'confirm') }}
    </button>
  </footer>
</template>

<style scoped>

.scan-dialog-actions { margin-top: 14px; }

.scan-progress {
  min-width: 0;
  margin: 0 auto 0 0;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  overflow-wrap: anywhere;
}

.scan-dialog-actions button { flex-shrink: 0; }
</style>
