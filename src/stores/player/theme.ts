import type { ThemeSnapshot } from '../../services/themes';
import type { RemoteContext } from '../../plugins/remote-client/service';
import type { Ref } from 'vue';
import type { AppTheme, CustomTheme } from '../../types/music';
import type {} from '../../plugins/ui-theme';
interface Options {context:()=>RemoteContext|undefined;theme:Ref<AppTheme>;customThemes:Ref<CustomTheme[]>;onSettingsError:(error:unknown)=>void}
export function createPlayerThemeController({context,theme,customThemes,onSettingsError}:Options){
  function requireTheme(){const service=context()?.get('mono.ui-theme');if(!service)throw Error('UI theme service is unavailable');return service;}
  let saveQueue:Promise<void>=Promise.resolve();
  function applyTheme(){
    const currentTheme=customThemes.value.find(item=>item.id===theme.value);
    context()?.get('mono.ui-theme')?.apply({id:theme.value,variables:currentTheme?.variables,backgroundOpacity:currentTheme?.backgroundOpacity??undefined});
    persistStartupBackground();
  }
  function persistStartupBackground() {
    const current = context();
    if (!current) return;
    requestAnimationFrame(() => {
      if (context() !== current) return;
      const startupBg = getComputedStyle(document.documentElement).getPropertyValue('--smw-startup-bg').trim();
      if (startupBg) {
        void Promise.resolve().then(() => {
          if (context() !== current) return;
          return current.get('mono.ui-theme')?.writeStartupBackground(startupBg);
        }).catch(onSettingsError);
      }
    });
  }

  function receiveTheme(snapshot:ThemeSnapshot){customThemes.value=snapshot.themes;theme.value=snapshot.activeTheme;applyTheme();}

  function mutateTheme(action: () => Promise<ThemeSnapshot>) {
    const mutation = saveQueue.then(async () => {
      const snapshot = await action();
      receiveTheme(snapshot);
    });
    saveQueue = mutation.catch(onSettingsError);
    return mutation;
  }

  function setTheme(id: AppTheme) {
    return mutateTheme(() => requireTheme().selectTheme(id));
  }

  function addCustomTheme(theme: CustomTheme, useImmediately = true) {
    return mutateTheme(() => requireTheme().saveCustomTheme(theme,useImmediately));
  }

  function removeCustomTheme(themeId: CustomTheme['id']) {
    return mutateTheme(() => requireTheme().deleteCustomTheme(themeId));
  }

  return {reloadThemes:()=>mutateTheme(()=>requireTheme().listThemes()),addCustomTheme,removeCustomTheme,setTheme,receiveTheme};
}
