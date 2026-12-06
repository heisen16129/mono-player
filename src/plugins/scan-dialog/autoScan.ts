import { shallowRef } from 'vue';
import type { FolderWatchSnapshot } from '../../../packages/plugin-contracts/src/library';
import type { createSettingsLoading } from '../../plugin-host/ui/settingsLoading';
import type { LibraryService } from '../library/types';
import { getErrorMessage } from '../../utils/error';

export function createAutoScan(library:LibraryService, settings:ReturnType<typeof createSettingsLoading>) {
 const namespace = 'mono.scan-dialog';
 const enabled=shallowRef(false), roots=shallowRef<FolderWatchSnapshot['roots']>([]), scanning=shallowRef(''), error=shallowRef('');
 const lastScan=shallowRef<Record<string,string>>({});
 const pending=new Set<string>();let active=true,timer:ReturnType<typeof setTimeout>|undefined,busy=false,ready=false;
 let syncQueue = Promise.resolve();
 let scanJobId: string | undefined;
 const cancelRunningScan = () => {
  if (scanJobId) void library.cancelScan(scanJobId).catch(() => {});
 };
 const stops: Array<() => void> = [];
 function syncMonitor() {
  syncQueue = syncQueue.then(async () => {
   if (!active || !ready) return;
   const watching = enabled.value;
   const snapshot = await library.watchFolders(watching);
   if (!active || watching !== enabled.value) return;
   roots.value = snapshot.roots;
   if (watching) {
    for (const path of snapshot.changed) pending.add(path);
    void tick();
   }
  }).catch(cause => { if (active) error.value = getErrorMessage(cause); });
 }
 async function tick() {
  if(!active || !enabled.value || busy || !pending.size)return;
  clearTimeout(timer);
  busy=true;
  try {
   if(!(await library.scanState()).running && active && enabled.value && pending.size) {
    const path=pending.values().next().value!;pending.delete(path);scanning.value=path;
    try {
     const outcome=await library.runScan([path],()=>active && enabled.value,jobId=>{scanJobId=jobId;});
     if(active && outcome.status==='completed'){lastScan.value={...lastScan.value,[path]:new Date().toLocaleString()};error.value='';}
    } catch(cause){if(active && enabled.value){const message=getErrorMessage(cause);if(message.includes('already running'))pending.add(path);else error.value=message;}}
    finally{scanJobId=undefined;scanning.value='';}
   }
  } catch(cause){if(active)error.value=getErrorMessage(cause);}
  finally{busy=false;if(active && enabled.value && pending.size)timer=setTimeout(()=>void tick(),1000);}
 }
 const subscriptions = Promise.all(['foldersChanged', 'changed'].map(async topic => {
  const stop = await library.on(topic as 'foldersChanged' | 'changed', () => { if (enabled.value) syncMonitor(); });
  if (active) stops.push(stop); else stop();
 }));
 void subscriptions.catch(cause => { if (active) error.value = getErrorMessage(cause); });
 async function setEnabled(value:boolean){
  try {await settings.update(namespace,{autoScanEnabled:value});if(!value){pending.clear();error.value='';}}
  catch(cause){error.value=getErrorMessage(cause);}
 }
 const unsubscribe = settings.subscribe((changed, value) => {
  if (changed !== namespace || !active) return;
  const enabledNext = Boolean(value.autoScanEnabled);
  if (ready && enabled.value === enabledNext) return;
  enabled.value = enabledNext;
  ready = true;
  if (!enabledNext) { pending.clear(); clearTimeout(timer); cancelRunningScan(); }
  void subscriptions.then(() => syncMonitor()).catch(() => {});
 });
 return {enabled,roots,scanning,error,lastScan,setEnabled,
  load(){void settings.load(namespace).catch(cause=>{if(active)error.value=getErrorMessage(cause);});},
  recheck(path:string){if(ready && enabled.value){pending.add(path);void tick();}},
  dispose(){active=false;cancelRunningScan();unsubscribe();for(const stop of stops)stop();pending.clear();clearTimeout(timer);void syncQueue.then(()=>library.watchFolders(false)).catch(()=>{});},
 };
}
export type AutoScan = ReturnType<typeof createAutoScan>;
