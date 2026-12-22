import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-tokens.css?inline';
import pluginStyle1 from './pink.css?inline';
import pluginStyle2 from './styles/theme-layout.css?inline';
import pluginStyle3 from './styles/responsive-layout.css?inline';
import typography from './styles/typography.css?inline';
import { registerAppearanceTab } from '../appearance-ui/contribution';
import { captureThemeAppearance } from './appearance';
import View from './components/ThemeView.vue';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withFileStorage } from '../storage-files/vue';
import { createBackgroundMedia } from '../../platform/backgroundMedia';
import { withBackgroundMedia } from '../../composables/useBackgroundResource';
import type { Context } from '@deepseek-ai/cordis';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type { UiThemeController, ThemeSnapshot } from '../../../packages/plugin-contracts/src/ui-theme';
import type {} from '../../../packages/plugin-contracts/src/ui-theme-service-remote';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/ui-theme-service-remote.json';
import { createUiTheme } from './model';

export const name = 'mono.theme-ui';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 0 }, { css: pluginStyle1, order: 1 }, { css: typography, order: 1 }, { css: pluginStyle2, order: 14 }, { css: pluginStyle3, order: 29 }]);
  const remote = await (ctx as RemoteContext).remote.$mount({namespace:contract.serviceId,methods:Object.keys(contract.methods).filter(method => method !== 'listStartupStyles' && method !== 'selectStartupStyle'),events:['changed']});
  const renderer = createUiTheme(document.documentElement);
  const listeners = new Set<(snapshot:ThemeSnapshot)=>void>();
  let active=true;
  ctx.effect(()=>()=>{active=false;listeners.clear();renderer.dispose();});
  let publication=Promise.resolve();
  const service: UiThemeController & { openTab(): void } = {
    openTab() {
      // Layout needs the theme controller before navigation can start.
      const navigation = ctx.get('mono.navigation') as NavigationService | undefined;
      if (!navigation) throw new Error('Navigation service is unavailable');
      navigation.open('page.ui-theme', { tab: 'theme' });
    },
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
  registerAppearanceTab(ctx, { id: 'theme', label: '主题样式', englishLabel: 'Theme styles', order: 0 },
    withFileStorage(withBackgroundMedia(View, createBackgroundMedia(ctx)), ctx['mono.storage-files']));

}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.theme-ui': UiThemeController & { openTab(): void } }
}
