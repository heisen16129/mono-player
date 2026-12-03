import type { Component } from 'vue';
// Shares rendering authority for the controls slot; it carries no playback operations.
export function createPlaybackControlsView(){
  let component:Component|null=null,active=true;const listeners=new Set<()=>void>();
  const publish=()=>{for(const listener of listeners)listener();};
  return {getSnapshot:()=>component,subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
    attach(view:Component){if(!active)return()=>{};component=view;publish();return()=>{if(active&&component===view){component=null;publish();}};},
    dispose(){active=false;component=null;publish();listeners.clear();},
  };
}
