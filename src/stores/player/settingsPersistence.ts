import type { Ref } from 'vue';
import type { RemoteContext } from '../../plugins/remote-client/service';
import type { PlayerSettings } from '../../types/music';

interface Options {fields:Record<string,readonly string[]>; context:()=>RemoteContext|undefined; settings:Ref<PlayerSettings>; onSettingsError:(error:unknown)=>void }
export function createPlayerSettingsPersistence({context,settings,onSettingsError,fields:settingsFields}:Options){
  const requireContext=()=>{const current=context();if(!current)throw Error('Application plugin context is unavailable');return current;};
  let saveQueue:Promise<void>=Promise.resolve();
  const pendingFields = new Map<string, number>();
  let settingsLoaded = false;
  let savedSettings = JSON.parse(JSON.stringify(settings.value)) as PlayerSettings;
  function markSettingsLoaded() { savedSettings = JSON.parse(JSON.stringify(settings.value)); settingsLoaded=true; }
  function changedValue(previous:unknown,next:unknown):unknown {
    if(JSON.stringify(previous)===JSON.stringify(next))return undefined;
    if(previous && next && typeof previous==='object' && typeof next==='object' && !Array.isArray(previous) && !Array.isArray(next)) {
      return Object.fromEntries(Object.entries(next).flatMap(([key,value])=>{
        const patch=changedValue((previous as Record<string,unknown>)[key],value);return patch===undefined?[]:[[key,patch]];
      }));
    }
    return next;
  }
  function persistSettings() {
    if(!settingsLoaded){onSettingsError(new Error('设置尚未加载完成，请稍后再保存。'));return;}
    const requested = JSON.parse(JSON.stringify(settings.value)) as PlayerSettings;
    const before = savedSettings;
    const changes = Object.entries(settingsFields).flatMap(([namespace, fields]) => {
      const patch = Object.fromEntries(fields.flatMap(key => {const value=changedValue(before[key as keyof PlayerSettings],requested[key as keyof PlayerSettings]);return value===undefined?[]:[[key,value]];}));
      return Object.keys(patch).length ? [{namespace, patch}] : [];
    });
    for (const {patch} of changes) for (const key of Object.keys(patch)) pendingFields.set(key,(pendingFields.get(key)??0)+1);
    // Queue only the edited fields; unrelated remote changes cannot be written back.
    savedSettings = requested;
    saveQueue = saveQueue.then(async () => {
      for (const change of changes) {
        let normalized:Partial<PlayerSettings>;
        try { normalized = await requireContext().remote['mono.settings'].update<Partial<PlayerSettings>>(change, {timeoutMs:30000}); }
        catch(error) {
          for(const key of Object.keys(change.patch)) if(JSON.stringify(savedSettings[key as keyof PlayerSettings])===JSON.stringify(requested[key as keyof PlayerSettings])) Object.assign(savedSettings,{[key]:before[key as keyof PlayerSettings]});
          onSettingsError(error);continue;
        }
        finally { for (const key of Object.keys(change.patch)) { const count=(pendingFields.get(key)??1)-1;if(count)pendingFields.set(key,count);else pendingFields.delete(key); } }
        for (const [key, value] of Object.entries(normalized)) {
          if (JSON.stringify(settings.value[key as keyof PlayerSettings]) === JSON.stringify(requested[key as keyof PlayerSettings])) {
            Object.assign(settings.value, {[key]:value});
            if(JSON.stringify(savedSettings[key as keyof PlayerSettings])===JSON.stringify(requested[key as keyof PlayerSettings]))Object.assign(savedSettings,{[key]:value});
          }
        }
      }
    }).catch(onSettingsError);
  }

  function receiveSettings(namespace:string,value:Partial<PlayerSettings>) {
    if(!settingsLoaded)return;
    const fields=settingsFields[namespace as keyof typeof settingsFields] as readonly string[]|undefined;
    if(!fields)return;
    for(const key of fields) {
      if(!(key in value) || pendingFields.has(key))continue;
      if(JSON.stringify(settings.value[key as keyof PlayerSettings])===JSON.stringify(savedSettings[key as keyof PlayerSettings])) Object.assign(settings.value,{[key]:value[key as keyof PlayerSettings]});
      Object.assign(savedSettings,{[key]:value[key as keyof PlayerSettings]});
    }
  }


  return {persistSettings,markSettingsLoaded,receiveSettings,
    async whenSettingsSaved(){let pending:Promise<void>;do{pending=saveQueue;await pending;}while(pending!==saveQueue);},
  };
}
