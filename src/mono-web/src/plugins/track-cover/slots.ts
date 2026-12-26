import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import type {} from '../ui-slots';
import type {} from '../track-table';
import CoverSetting from './CoverSetting.vue';

export function registerCoverSlots(ctx: Context, component: Component) {
  ctx.effect(() => ctx['mono.track-table'].slots.whenDeclared('track-table.row.cover', slot => slot.register({ kind: 'list', id: 'mono.track-cover', component })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('playback-queue.row.cover', slot => slot.register({ kind: 'list', id: 'mono.track-cover', component })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track-table.column.settings', slot => slot.register({ kind: 'list', id: 'mono.track-cover', component: CoverSetting })));
}
