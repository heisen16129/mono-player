import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type {} from '../ui-slots';
import Tab from './components/PluginPageTab.vue';

type PluginPageTabSpec = { id: string; labelKey: string; order: number; searchLabelKey?: string };

export function connectPluginPageTab(slots: SlotRegistry, tab: PluginPageTabSpec, panel: Component) {
  if (tab.id === 'installed') throw new Error('The installed tab is reserved');
  const releasePanel = slots.whenDeclared('plugins.tab', target => target.register({
    kind: 'keyed', key: tab.id, component: panel, bindings: { searchLabelKey: tab.searchLabelKey },
  }));
  let releaseTab: () => void;
  try {
    releaseTab = slots.whenDeclared('plugins.tabs', target => target.register({
      kind: 'list', id: tab.id, order: tab.order, component: Tab, bindings: { id: tab.id, labelKey: tab.labelKey, order: tab.order }, inheritSlotProps: true,
    }));
  } catch (error) {
    releasePanel();
    throw error;
  }
  return () => { releaseTab(); releasePanel(); };
}

export function registerPluginPageTab(ctx: Context, tab: PluginPageTabSpec, panel: Component) {
  ctx.effect(() => connectPluginPageTab(ctx['mono.slots'], tab, panel));
}
