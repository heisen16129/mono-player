import { lyricsHostBackgroundSlot } from '../lyrics-background/outlet';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/base.css?inline';
import pluginStyle1 from './styles/theme-layout.css?inline';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import type { Context } from '@deepseek-ai/cordis';
import AppShellLayout from './ShellLayout.vue';
import type {} from '../ui-slots';
import { createLayoutService } from './model';
import type { LayoutService, LibraryPanelService } from '../../../packages/plugin-contracts/src/ui-layout';
import { createLibraryPanelService } from './panel';
import { browserPanelEnvironment } from './platform';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';
import { createDesktopActions } from './desktop';

export const name = 'mono.ui-layout';
export const inject = ['mono.slots', 'mono.remote-client', 'mono.theme-ui'];
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 2 }, { css: pluginStyle1, order: 18 }]);
  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.settings-host-service', methods: ['read', 'update', 'reset'], events: ['changed'] });
  const slots = ctx['mono.slots'];
  const layout = createLayoutService(slots, createDesktopActions(ctx));
  ctx.provide('mono.layout', layout);
  ctx.provide('mono.application.context', ctx as RemoteContext);
  ctx.effect(() => () => layout.dispose());
  const panel = createLibraryPanelService({ readWidth: () => (ctx as RemoteContext).remote['mono.settings-host-service'].read<{width:number|null}>({namespace:'mono.ui-layout.panel'}).then(value=>value.width), writeWidth: width => (ctx as RemoteContext).remote['mono.settings-host-service'].update({namespace:'mono.ui-layout.panel',patch:{width}}).then(()=>{}) }, browserPanelEnvironment());
  ctx.provide('mono.layout.panel', panel);
  ctx.effect(() => () => panel.dispose());
  if (typeof window !== 'undefined') ctx.effect(() => {
    const update = () => { if (typeof window.innerWidth === 'number') layout.updateViewport(window.innerWidth); };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  });
  ctx.effect(() => slots.register('root', {
    kind: 'single', component: withBackgroundMedia(AppShellLayout, createBackgroundMedia(ctx)),
    children: {
      'shell.navigation': { kind: 'single' },
      'shell.window-controls': { kind: 'single' },
      'shell.content': { kind: 'single' },
      'player.bar': { kind: 'single' },
      'settings.page': { kind: 'single' },
      'lyrics.page': { kind: 'single' },
      [lyricsHostBackgroundSlot]: { kind: 'single' },
      'shell.overlay': { kind: 'list' },
      'shell.notifications': { kind: 'list' },
      'shell.settings-overlays': { kind: 'list' },
    },
  }));

}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.application.context': RemoteContext; 'mono.layout': LayoutService; 'mono.layout.panel': LibraryPanelService }
}
