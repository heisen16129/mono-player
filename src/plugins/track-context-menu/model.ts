import type { TrackContextMenuModel } from './types/menu';
export function createMenu(){let value:TrackContextMenuModel|null=null,active=true;const listeners=new Set<()=>void>();return {getSnapshot:()=>value,subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},open(next:TrackContextMenuModel){if(!active)return;value=Object.freeze(next);for(const fn of [...listeners])fn();},close(){if(!active||!value)return;value=null;for(const fn of [...listeners])fn();},dispose(){active=false;value=null;listeners.clear();}};}
export type MenuService=ReturnType<typeof createMenu>;
