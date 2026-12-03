import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import TrackMenuSetting from './TrackMenuSetting.vue';

export function registerTrackMenuSetting(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track-table.menu.settings', target => target.register({
    kind: 'list', id: 'mono.cover-editor', order: 20, component: TrackMenuSetting,
  })));
}
