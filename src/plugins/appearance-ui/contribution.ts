import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import type { SlotProps } from '../../../packages/plugin-contracts/src/ui-slots';
import type {} from '../ui-slots';
import Tab from './AppearanceTab.vue';

export function registerAppearanceTab(ctx: Context, tab: { id: string; label: string; englishLabel: string; order: number }, component: Component, bindings?: SlotProps) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('appearance.tabs', target => target.register({
    kind: 'list', id: tab.id, order: tab.order, component: Tab, bindings: tab, inheritSlotProps: true,
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('appearance.tab', target => target.register({
    kind: 'keyed', key: tab.id, component, bindings,
  })));
}
