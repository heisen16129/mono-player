import type { Locale } from '../../types/music';
export interface LanguagePreferences {locale:Locale}
interface Backend {read():Promise<LanguagePreferences>;write(locale:Locale):Promise<LanguagePreferences>}
export function createUiLanguage(backend:Backend,apply:(locale:Locale)=>void){
  let active=true,revision=0;
  let writes:Promise<unknown>=Promise.resolve();
  return {
    async load(){const request=revision;const value=await backend.read();if(active&&request===revision)apply(value.locale);},
    async select(locale:Locale){
      if(!active)throw Error('UI language plugin has stopped');
      const request=++revision;
      const write=writes.catch(()=>{}).then(()=>{if(!active)throw Error('UI language plugin has stopped');return backend.write(locale);});
      writes=write;
      const value=await write;if(active&&request===revision)apply(value.locale);
    },
    receive(value:LanguagePreferences){if(active){revision++;apply(value.locale);}},
    dispose(){active=false;revision++;},
  };
}
export type UiLanguageController=ReturnType<typeof createUiLanguage>;
