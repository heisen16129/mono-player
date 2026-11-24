import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import DesktopLyricsSetting from './DesktopLyricsSetting.vue';
import { createDesktopStyles, withDesktopStyles } from './styles';
import { createCardLyricsPlugin } from './card';

export async function registerDesktopLyricsSettings(ctx: Context) {
  const slots = ctx.get('mono.slots');
  if (!slots) return;
  const consumer = ctx.get('mono.application.context') as RemoteContext;
  const styles = createDesktopStyles();
  await ctx.plugin(createCardLyricsPlugin(styles));
  ctx.effect(() => slots.whenDeclared('settings.lyrics.extensions', target => target.register({
    kind: 'list', id: 'mono.desktop-lyrics', order: 10, component: withPluginContext(withDesktopStyles(DesktopLyricsSetting, styles), consumer),
  })));
}
