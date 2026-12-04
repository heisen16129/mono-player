import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-tokens.css?inline';
import pluginStyle1 from './pink.css?inline';
import pluginStyle2 from './styles/theme-layout.css?inline';
import pluginStyle3 from './styles/responsive-layout.css?inline';
import typography from './styles/typography.css?inline';
import { openPluginPage } from '../navigation/open';
import { captureThemeAppearance } from './appearance';
import View from './components/ThemeView.vue';
import NavigationEntry from './NavigationEntry.vue';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withFileStorage } from '../storage-files/vue';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';
import type { Context } from '@deepseek-ai/cordis';
import type { UiThemeController, ThemeSnapshot } from '../../../packages/plugin-contracts/src/ui-theme';
import type {} from '../../../packages/plugin-contracts/src/ui-theme-service-remote';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/ui-theme-service-remote.json';
import { createUiTheme } from './model';

export const name = 'mono.theme-ui';
export const inject = ['mono.pages', 'mono.remote-client','mono.slots','mono.storage-files'];
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 0 }, { css: pluginStyle1, order: 1 }, { css: typography, order: 1 }, { css: pluginStyle2, order: 14 }, { css: pluginStyle3, order: 29 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.ui-theme',
    matches: ({ state }) => state.activeView === 'themes',
    resolve: (_context, params) => ({ key: 'page.ui-theme', props: { ...params } }),
  }));

  const remote = await (ctx as RemoteContext).remote.$mount({namespace:contract.serviceId,methods:Object.keys(contract.methods),events:['changed']});
  const renderer = createUiTheme(document.documentElement);
  const listeners = new Set<(snapshot:ThemeSnapshot)=>void>();
  let active=true;
  ctx.effect(()=>()=>{active=false;listeners.clear();renderer.dispose();});
  let publication=Promise.resolve();
  const service:UiThemeController={
    apply:selection=>{
      renderer.apply(selection);
      const appearance=captureThemeAppearance(document.documentElement);
      publication=publication.then(async()=>{if(active)await remote.publishAppearance({appearance});}).catch(error=>{if(active)console.warn('Theme appearance publication failed',error);});
    },
    listThemes:()=>remote.listThemes<ThemeSnapshot>({}, {timeoutMs:30000}),
    selectTheme:id=>remote.selectTheme<ThemeSnapshot>({id}, {timeoutMs:30000}),
    saveCustomTheme:(theme,activate)=>remote.saveCustomTheme<ThemeSnapshot>({theme,activate}, {timeoutMs:30000}),
    deleteCustomTheme:id=>remote.deleteCustomTheme<ThemeSnapshot>({id}, {timeoutMs:30000}),
    writeStartupBackground:async value=>{await remote.writeStartupBackground({value});},
    subscribe(listener){if(!active)throw Error('UI theme service has stopped');listeners.add(listener);return ()=>{listeners.delete(listener);};},
  };
  let eventRevision=0;
  const subscription=await remote.$subscribe('changed',async()=>{
    const revision=++eventRevision;
    const snapshot=await service.listThemes();if(active && revision===eventRevision)for(const listener of [...listeners])listener(snapshot);
  });
  void subscription.done.catch(error=>{if(active)console.warn('Theme subscription failed',error);});
  ctx.effect(()=>()=>{void subscription.close().catch(console.warn);});
  ctx.provide('mono.theme-ui',service);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.account-actions', target =>
    target.register({ kind: 'list', id: name, order: 10, component: NavigationEntry, bindings: { onOpenTheme: () => openPluginPage(ctx, { activeView: 'themes' }) } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.ui-theme', component: withFileStorage(withBackgroundMedia(View, createBackgroundMedia(ctx)), ctx['mono.storage-files']),
  })));

}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.theme-ui': UiThemeController }
}
