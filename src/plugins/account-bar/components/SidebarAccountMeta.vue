<script setup lang="ts">
import { useSlotOutlet } from '../../ui-slots/renderer';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
defineProps<{ locale: Locale }>();
const AccountInfo = useSlotOutlet();
</script>

<template>
  <span class="account-meta">
    <strong>Mono</strong>
    <AccountInfo name="navigation.account-info">
      <small>{{ t(locale, 'online') }}</small>
    </AccountInfo>
  </span>
</template>

<style scoped>
.account-meta {
  display: grid;
  gap: 3px;
  min-width: 0;
  max-width: 150px;
  overflow: hidden;
  opacity: 1;
  line-height: 1;
  white-space: nowrap;
  transform: translateX(0);
  transition:
    opacity 120ms ease,
    transform 220ms var(--sidebar-motion-easing, cubic-bezier(0.22, 0.76, 0.22, 1));
}

.account-meta strong,
.account-meta small {
  display: flex;
  align-items: center;
  gap: 4px;
}

.account-meta strong {
  color: var(--smw-text-primary);
  font-size: 13px;
  font-weight: 620;
  line-height: 15px;
}

.account-meta small {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

</style>
