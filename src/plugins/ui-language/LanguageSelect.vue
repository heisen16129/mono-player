<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown } from '@lucide/vue';
import SettingsOptionSelect from '../../components/settings/SettingsOptionSelect.vue';
import { translations } from './translations';
import { t } from './i18n';
import type { Locale } from './types/locale';

const props = defineProps<{
  locale: Locale;
}>();

const languages = computed(() => [...new Map([{locale:'zh-CN',name:'简体中文'}, {locale:'en-US',name:'English'}, ...translations.packs.value].map(pack => [pack.locale, pack])).values()]);
const emit = defineEmits<{
  setLocale: [locale: Locale];
}>();

const options = computed(() => [
  { id: 'system', name: t(props.locale, 'autoLanguage') },
  ...(props.locale !== 'system' && !languages.value.some(item => item.locale === props.locale)
    ? [{ id: props.locale, name: `${props.locale} (unavailable)` }] : []),
  ...languages.value.map(language => ({ id: language.locale, name: language.name })),
]);
const selectedName = computed(() => options.value.find(option => option.id === props.locale)?.name);
function setLocale(value: string) {
  emit('setLocale', value as Locale);
}
</script>

<template>
  <details class="field-row" open>
    <summary>{{ t(locale, 'language') }}</summary>
    <div class="language-select">
      <SettingsOptionSelect :options="options" :locale="locale" :value="locale" :label="t(locale, 'language')" @change="setLocale">
        <span class="language-trigger"><span>{{ selectedName }}</span><ChevronDown :size="14" aria-hidden="true" /></span>
      </SettingsOptionSelect>
    </div>
  </details>
</template>

<style scoped>
.field-row {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

.field-row summary {
  position: relative;
  padding-right: 20px;
  list-style: none;
  cursor: pointer;
  margin: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-section-title);
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.field-row[open] > summary::after { content: '▾'; }

.language-select { margin-top: 14px; }
.language-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
  box-sizing: border-box;
  padding: 0 12px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: var(--smw-text-body);
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
}
.language-trigger:hover { border-color: var(--smw-text-muted); }
</style>
