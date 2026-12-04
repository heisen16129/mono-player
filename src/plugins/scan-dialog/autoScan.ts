import { shallowRef } from 'vue';
import type { CoreLibrary, FolderWatchSnapshot } from '../../../packages/plugin-contracts/src/library';
import type { createSettingsLoading } from '../../plugin-host/ui/settingsLoading';
import { runLibraryScan } from '../library/services/libraryScan';
import { getErrorMessage } from '../../utils/error';

export function createAutoScan(library:CoreLibrary, settings:ReturnType<typeof createSettingsLoading>) {
 const namespace = 'mono.scan-dialog';
 const enabled=shallowRef(false), roots=shallowRef<FolderWatchSnapshot['roots']>([]), scanning=shallowRef(''), error=shallowRef('');
 const lastScan=shallowRef<Record<string,string>>({});
 const pending=new Set<string>();let active=true,timer:ReturnType<typeof setTimeout>|undefined,busy=false,ready=false;
 async function tick() {
  if(!active || busy)return;busy=true;
  try {
   const snapshot=await library.watchFolders(enabled.value);if(!active)return;
   roots.value=snapshot.roots;
   if(enabled.value)for(const path of snapshot.changed)pending.add(path);else pending.clear();
   if(enabled.value && pending.size && !(await library.scanState()).running) {
    const path=pending.values().next().value!;pending.delete(path);scanning.value=path;
    try {
     const canceled=await runLibraryScan(library,[path],()=>active && enabled.value,()=>{});
     if(active && !canceled){lastScan.value={...lastScan.value,[path]:new Date().toLocaleString()};error.value='';}
    } catch(cause){if(active && enabled.value){const message=getErrorMessage(cause);if(message.includes('already running'))pending.add(path);else error.value=message;}}
    finally{scanning.value='';}
   }
  } catch(cause){if(active)error.value=getErrorMessage(cause);}
  finally{busy=false;if(active)timer=setTimeout(()=>void tick(),1000);}
 }
 async function setEnabled(value:boolean){
  try {await settings.update(namespace,{autoScanEnabled:value});if(!value){pending.clear();error.value='';}}
  catch(cause){error.value=getErrorMessage(cause);}
 }
 const unsubscribe = settings.subscribe((changed, value) => {
  if (changed !== namespace || !active) return;
  enabled.value = Boolean(value.autoScanEnabled);
  if (!ready) { ready = true; void tick(); }
 });
 return {enabled,roots,scanning,error,lastScan,setEnabled,
  load(){void settings.load(namespace).catch(cause=>{if(active)error.value=getErrorMessage(cause);});},
  recheck(path:string){if(ready && enabled.value)pending.add(path);},
  dispose(){active=false;unsubscribe();pending.clear();if(timer)clearTimeout(timer);void library.watchFolders(false).catch(()=>{});},
 };
}
export type AutoScan = ReturnType<typeof createAutoScan>;
