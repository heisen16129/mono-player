import { computed, ref, watch } from 'vue';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { usePlaybackSeek } from '../playback/useSeek';
import { usePlayerStore } from '../../stores/player';
export function usePlaybackProgress(){
  const player=usePlayerStore(),{activeTrack}=usePlaybackTrack(),{playbackTime}=usePlaybackClock();
  const seek=usePlaybackSeek(()=>activeTrack.value),draft=ref<number|null>(null);
  const duration=computed(()=>activeTrack.value?.duration??0);
  const progress=computed(()=>draft.value??(duration.value>0?Math.min(100,Math.max(0,playbackTime.value/duration.value*100)):0));
  watch([()=>activeTrack.value?.id,()=>activeTrack.value?.path],()=>{draft.value=null;},{flush:'sync'});
  function preview(event:Event){const value=Number((event.target as HTMLInputElement).value);if(Number.isFinite(value))draft.value=Math.min(100,Math.max(0,value));}
  async function commit(){
    const percent=draft.value,track=activeTrack.value;
    if(percent===null || !track || duration.value<=0){draft.value=null;return;}
    try{await seek(duration.value*percent/100);}catch(error){player.getPlaybackService()?.reportError(error);}
    finally{if(activeTrack.value===track)draft.value=null;}
  }
  return {duration,progress,preview,commit};
}
