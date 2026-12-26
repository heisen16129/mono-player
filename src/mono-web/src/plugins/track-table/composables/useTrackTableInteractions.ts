import { shallowRef, toValue, type MaybeRefOrGetter } from 'vue';
import { selectTrack } from '../selection';
import type { Track } from '../../../types/music';
import type { TableMenuRequest } from '../types/contextMenu';

export function useTrackTableInteractions(options:{playTrack:(track:Track)=>Promise<void>;enableContextMenu:MaybeRefOrGetter<boolean|undefined>;menuContext:()=>string}) {
  const menuRequest=shallowRef<TableMenuRequest|null>(null);
  function handleTrackClick(event:MouseEvent,track:Track){
    if(event.detail>=2){if(track.path)void options.playTrack(track);return;}selectTrack(track);
  }
  function handleTrackContextMenu(event:MouseEvent,track:Track){
    if(!toValue(options.enableContextMenu))return;
    event.preventDefault();event.stopPropagation();selectTrack(track);
    menuRequest.value={track,x:event.clientX,y:event.clientY,context:options.menuContext()};
  }
  return {handleTrackClick,handleTrackContextMenu,menuRequest};
}
