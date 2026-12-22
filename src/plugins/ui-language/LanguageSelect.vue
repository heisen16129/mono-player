<script setup lang="ts">
import { computed } from 'vue';
import SettingsOptionSelect from '../../components/settings/SettingsOptionSelect.vue';
import { availableLanguages } from './translations';
import { t } from './i18n';
import type { Locale } from './types/locale';

const props = defineProps<{
  locale: Locale;
}>();

const languages = computed(availableLanguages);
const emit = defineEmits<{
  setLocale: [locale: Locale];
}>();

const options = computed(() => [
  { id: 'system', name: t(props.locale, 'autoLanguage') },
  ...(props.locale !== 'system' && !languages.value.some(item => item.locale === props.locale)
    ? [{ id: props.locale, name: `${props.locale} (unavailable)` }] : []),
  ...languages.value.map(language => ({ id: language.locale, name: language.name })),
]);
function setLocale(value: string) {
  emit('setLocale', value as Locale);
}
</script>

<template>
  <details class="general-card" open>
    <summary>{{ t(locale, 'language') }}</summary>
    <div class="general-card-body">
      <SettingsOptionSelect :options="options" :value="locale" :label="t(locale, 'language')" @change="setLocale" />
    </div>
  </details>
</template>
