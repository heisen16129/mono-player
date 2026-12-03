import { bindRuntimeEvents } from '../plugin-manager-ui/runtimeEvents';
import { registerPackageLanguages } from './packages';
import type {} from '../../../packages/plugin-contracts/src/ui-language-remote';
import pluginMessages from './plugin-messages-en.json';
import { translations, translationLocale, type LanguagePack } from './translations';
import type { Context } from '@deepseek-ai/cordis';
import { watch } from 'vue';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { usePlayerStore } from '../../stores/player';
import { resolveLocale } from './i18n';
import LanguageSetting from './LanguageSetting.vue';
import { createUiLanguage,type UiLanguageController,type LanguagePreferences } from './model';
import { refreshSystemLanguage } from './locale';
import { I18nService } from './service';

let currentPluginMessages = pluginMessages;
const englishUpdates = new Set<() => void>();
if (import.meta.hot) {
  import.meta.hot.accept('./plugin-messages-en.json', next => {
    if (!next) return;
    currentPluginMessages = next.default;
    for (const update of englishUpdates) update();
  });
  import.meta.hot.dispose(() => englishUpdates.clear());
}

export const name='mono.ui-language';
export const inject=['mono.slots','mono.remote-client','mono.gateway'];
export async function apply(ctx:Context){
  const remote=await (ctx as RemoteContext).remote.$mount({namespace:'mono.settings',methods:['read','update'],events:['changed']});
  const channel=await (ctx as RemoteContext).remote.$mount({namespace:'mono.ui-language-service',methods:['publish'],events:[]});
  const player=usePlayerStore();
  let active=true;
  refreshSystemLanguage();
  const language=createUiLanguage({read:()=>remote.read<LanguagePreferences>({namespace:name}),write:locale=>remote.update<LanguagePreferences>({namespace:name,patch:{locale}})},locale=>{player.settings.locale=locale;});
  ctx.effect(()=>()=>{active=false;language.dispose();});
  ctx.provide(name,language);
  new I18nService(ctx);
  ctx.effect(() => registerPackageLanguages(ctx));
  bindRuntimeEvents(ctx);
  ctx.effect(() => {
    const register = () => translations.register({locale:'en-US',name:'English',messages:currentPluginMessages});
    let release = register();
    const update = () => { release(); release = register(); };
    englishUpdates.add(update);
    return () => { englishUpdates.delete(update); release(); };
  });
  ctx.effect(() => () => translations.dispose());
  ctx.effect(()=>{
    const previous=document.documentElement.lang;
    const stop=watch(()=>resolveLocale(player.settings.locale),locale=>{document.documentElement.lang=locale;translationLocale.value=locale;},{immediate:true,flush:'sync'});
    window.addEventListener('languagechange',refreshSystemLanguage);
    return ()=>{stop();window.removeEventListener('languagechange',refreshSystemLanguage);document.documentElement.lang=previous;};
  });
  let eventRevision=0;
  const subscription=await remote.$subscribe('changed',async event=>{
    if((event as {namespace:string}).namespace!==name)return;
    const revision=++eventRevision;
    const value=await remote.read<LanguagePreferences>({namespace:name});
    if(active && revision===eventRevision)language.receive(value);
  });
  void subscription.done.catch(error=>{if(active)console.warn('Language subscription failed',error);});
  ctx.effect(()=>()=>{void subscription.close().catch(console.warn);});
  await language.load();
  let publishing: Promise<unknown> = Promise.resolve();
  ctx.effect(() => watch(() => ({locale:translationLocale.value,packs:translations.packs.value}), snapshot => {
    publishing=publishing.catch(()=>{}).then(()=>active ? channel.publish(snapshot) : undefined);
    void publishing.catch(error=>{if(active)console.warn('Language publication failed',error);});
  }, {immediate:true}));
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.general.extensions',target=>target.register({kind:'list',id:name,order:10,component:withPluginContext(LanguageSetting,ctx)})));
}
declare module '@deepseek-ai/cordis/lib/types/context'{interface Context{'mono.ui-language':UiLanguageController; 'mono.i18n':{scope:typeof translations.scope;register(pack:LanguagePack):()=>void}}}
