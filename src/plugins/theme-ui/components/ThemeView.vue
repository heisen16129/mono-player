<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import blueWhitePreview from '../../../assets/theme-previews/blue-white.svg';
import pinkPreview from '../../../assets/theme-previews/pink.svg';
import { resolveLocale, t } from '../../ui-language/i18n';
import { usePlayerStore } from '../../../stores/player';
import type { AppTheme } from '../../../types/music';
import { getErrorMessage } from '../../../utils/error';
import LocalThemeGrid from './LocalThemeGrid.vue';
import ThemeHeader from './ThemeHeader.vue';
import type { BuiltInThemeCard, LocalThemeGridListeners, LocalThemeGridProps } from './types';

const player = usePlayerStore();

const localThemeCards = computed<BuiltInThemeCard[]>(() => [
  {
    value: 'blueWhite',
    title: t(readSetting('locale'), 'blueWhiteTheme'),
    author: 'Mono Player',
    tone: 'blue-white',
    previewUrl: blueWhitePreview,
  },
  {
    value: 'pink',
    title: t(readSetting('locale'), 'pinkTheme'),
    author: 'Mono Player',
    tone: 'pink',
    previewUrl: pinkPreview,
  },
]);

const deleteThemeText = computed(() => resolveLocale(readSetting('locale')) === 'en-US' ? 'Delete theme' : '\u5220\u9664\u4e3b\u9898');
const customThemeCards = computed(() => player.customThemes);
const localThemeGridProps = computed<LocalThemeGridProps>(() => ({
  customPreviewStyle,
  customThemeCards: customThemeCards.value,
  deleteThemeText: deleteThemeText.value,
  localThemeCards: localThemeCards.value,
  locale: readSetting('locale'),
  selectedTheme: player.theme,
}));

const localThemeGridListeners: LocalThemeGridListeners = {
  onRemoveCustomTheme: removeCustomTheme,
  onSelectTheme: selectTheme,
};

function selectTheme(theme: AppTheme) {
  void player.setTheme(theme).catch((error) => { player.error = getErrorMessage(error); });
}

function removeCustomTheme(themeId: `custom:${string}`) {
  void player.removeCustomTheme(themeId).catch((error) => {
    player.error = getErrorMessage(error, '删除主题失败');
  });
}

function customPreviewStyle(variables: Record<string, string>) {
  return {
    '--cover-page': variables['--smw-bg-workspace'] || variables['--smw-bg-canvas'] || '#f5f5f5',
    '--cover-sidebar': variables['--smw-bg-sidebar'] || variables['--smw-bg-panel'] || '#ffffff',
    '--cover-border': variables['--smw-border'] || '#d9d9d9',
    '--cover-selected': variables['--smw-bg-selected'] || variables['--smw-bg-panel'] || '#e9e9e9',
    '--cover-line': variables['--smw-text-secondary'] || variables['--smw-button-primary'] || '#777777',
    '--cover-line-soft': variables['--smw-border-soft'] || variables['--smw-border'] || '#e7e7e7',
  };
}

</script>

<template>
  <section class="theme-view content-page">
    <ThemeHeader :title="t(readSetting('locale'), 'themeStyle')" />

    <LocalThemeGrid
      v-bind="{ ...localThemeGridProps, ...localThemeGridListeners }"
    />
  </section>
</template>

<style scoped>
.theme-view {
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  overflow: auto;
  padding-block: 12px 40px;
  background: var(--smw-bg-workspace);
}
</style>
