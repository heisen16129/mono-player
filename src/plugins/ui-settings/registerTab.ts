import type { Context } from '@deepseek-ai/cordis';
import type {} from './index';
import type {} from '../ui-slots';
import type { SettingsTab } from './model';
import type { Component } from 'vue';
import type { SlotDeclaration } from '../../../packages/plugin-contracts/src/ui-slots';
import type { FileStorage } from '../../../packages/plugin-contracts/src/storage-files';
import { withFileStorage } from '../storage-files/vue';

export function registerSettingsTab(ctx: Context, tab: SettingsTab, component: unknown, files?: FileStorage, children?: Readonly<Record<string, SlotDeclaration>>) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.tab', target => {
    const removeView = target.register({ kind: 'keyed', key: tab.id, component: files ? withFileStorage(component as Component, files) : component, children: { [`settings.${tab.id}.extensions`]: { kind: 'list' }, ...children } });
    let removeTab: () => void;
    try { removeTab = ctx['mono.ui-settings'].register(tab); }
    catch (error) { removeView(); throw error; }
    return () => { removeTab(); removeView(); };
  }));
}
