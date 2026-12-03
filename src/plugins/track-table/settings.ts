import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import TrackListSettings from './TrackListSettings.vue';

export function registerTrackListSettings(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.interface.extensions', target => target.register({
    kind: 'list', id: 'mono.track-table', order: 10, component: TrackListSettings,
    children: { 'track-table.column.settings': { kind: 'list' }, 'track-table.menu.settings': { kind: 'list' } },
  })));
}
