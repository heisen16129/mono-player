import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import type { SlotDeclaration } from '../../../packages/plugin-contracts/src/ui-slots';
import type {} from '../ui-slots';
import type { SettingsTab, SettingsTabsService } from '../ui-settings/model';

export const lyricsStyleTabSlot = 'settings.lyrics.style.tab';
export const lyricsAnimationSectionsSlot = 'settings.lyrics.animation.sections';
export const lyricsBackgroundSectionSlots = {
  types: 'settings.lyrics.background.types',
  common: 'settings.lyrics.background.common',
  source: 'settings.lyrics.background.source',
  sourceTabs: 'settings.lyrics.background.source-tabs',
  layout: 'settings.lyrics.background.layout',
  visual: 'settings.lyrics.background.visual',
  wash: 'settings.lyrics.background.wash',
  empty: 'settings.lyrics.background.empty',
  nomand: 'settings.lyrics.background.nomand',
  effects: 'settings.lyrics.background.effects',
  latent: 'settings.lyrics.background.latent',
  pixel: 'settings.lyrics.background.pixel',
  fluid: 'settings.lyrics.background.fluid',
  web: 'settings.lyrics.background.web',
  sections: 'settings.lyrics.background.sections',
} as const;

export const lyricsBackgroundCardSlots = Object.values(lyricsBackgroundSectionSlots)
  .filter(slot => slot !== lyricsBackgroundSectionSlots.sourceTabs && slot !== lyricsBackgroundSectionSlots.sections)
  .map(slot => slot + '.rows');

export const lyricsFontSlots = {
  rows: 'settings.lyrics.font.rows',
  afterFont: 'settings.lyrics.font.after-font',
  colorRows: 'settings.lyrics.font.colors.rows',
  presets: 'settings.lyrics.font.presets',
  afterPresets: 'settings.lyrics.font.after-presets',
  afterColors: 'settings.lyrics.font.after-colors',
  sections: 'settings.lyrics.font.sections',
} as const;

export function registerLyricsStyleTab(ctx: Context, tab: SettingsTab, component: Component, children?: Readonly<Record<string, SlotDeclaration>>) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared(lyricsStyleTabSlot, target => {
    const removePanel = target.register({ kind: 'keyed', key: tab.id, component, children });
    try {
      const removeTab = ctx['mono.lyrics-style-tabs'].register(tab);
      return () => { removeTab(); removePanel(); };
    } catch (error) {
      removePanel();
      throw error;
    }
  }));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.lyrics-style-tabs': SettingsTabsService }
}
