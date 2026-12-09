import type { RemoteClient } from './remote-client';
export interface LanguageSnapshot { locale:string; packs:{locale:string;name:string;messages:Record<string,Record<string,string>>}[] }
/** Call close from the consumer effect or page teardown. */
export async function connectLanguage(remote:RemoteClient,onChange:(snapshot:LanguageSnapshot)=>void=()=>{}) {
  const service=await remote.$mount({namespace:'mono.ui-language-host-service',methods:['snapshot'],events:['changed']});
  let current:LanguageSnapshot={locale:'en-US',packs:[]},active=true,revision=0;
  const receive=(value:LanguageSnapshot)=>{if(active){current=value;onChange(value);}};
  let subscription;
  try {
    subscription=await service.$subscribe('changed',value=>{revision++;receive(value as LanguageSnapshot);});
    const request=revision;
    const snapshot=await service.snapshot<LanguageSnapshot>({});
    if(request===revision)receive(snapshot);
  } catch(error) {await service.$close();throw error;}
  return {
    get locale(){return current.locale;},
    scope(namespace:string){return {t(key:string,fallback=key){for(const pack of current.packs){if(pack.locale===current.locale){const value=pack.messages[namespace]?.[key];if(value!==undefined)return value;}}return fallback;}};},
    done:subscription.done,
    async close(){if(!active)return;active=false;await subscription.close();await service.$close();},
  };
}
