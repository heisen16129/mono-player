import { bindRuntimeEvents } from '../../plugin-manager-ui/runtimeEvents';
import type { Context, Plugin } from '@deepseek-ai/cordis';
import * as manifest from './card-config.json';
import DesktopCard from './DesktopCard.vue';
import type { DesktopStyles } from '../styles';

export function createCardLyricsPlugin(styles: DesktopStyles): Plugin<void> {
  return { name: 'mono.desktop-lyrics.card', inject: ['mono.remote-client'], apply(ctx: Context) {
    bindRuntimeEvents(ctx);
    const options = manifest.configSchema.fields.find(field => field.key === 'cardStyle')?.options ?? [];
    ctx.effect(() => styles.register(options.map(option => ({ ...option, width: 380, height: 540, component: DesktopCard }))));
  } };
}
