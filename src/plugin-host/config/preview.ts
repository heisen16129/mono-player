import type { ConfigSnapshot } from '../../../packages/plugin-contracts/src/config';

// Ephemeral settings preview scoped to exactly the selected package revision.
const entries = new Map<string, Map<string, {owner:symbol;value:number}>>();
const watchers = new Map<string, Set<() => void>>();

export function setConfigPreview(pluginId:string, revision:string, field:string, owner:symbol, value?:number) {
  const key = pluginId + ':' + revision;
  const fields = entries.get(key) ?? new Map<string, {owner:symbol;value:number}>();
  if (value === undefined) {
    if (fields.get(field)?.owner !== owner) return;
    fields.delete(field);
  } else {
    if (!Number.isFinite(value) || fields.get(field)?.value === value && fields.get(field)?.owner === owner) return;
    fields.set(field,{owner,value});
  }
  if (fields.size) entries.set(key,fields); else entries.delete(key);
  for (const changed of watchers.get(pluginId) ?? []) changed();
}
export function watchConfigPreview(pluginId:string, changed:() => void) {
  const listeners = watchers.get(pluginId) ?? new Set();
  watchers.set(pluginId,listeners); listeners.add(changed);
  return () => { listeners.delete(changed); if (!listeners.size) watchers.delete(pluginId); };
}
export function mergeConfigPreview(pluginId:string, revision:string, raw:unknown) {
  const saved = raw as ConfigSnapshot | undefined;
  if (saved?.valid !== true || saved.packageRevision !== revision || !saved.value) return raw;
  const fields = entries.get(pluginId+':'+revision);
  if (!fields) return raw;
  const value = {...saved.value};
  for (const [field, preview] of fields) if (typeof value[field] === 'number') value[field] = preview.value;
  return {...saved,value};
}
