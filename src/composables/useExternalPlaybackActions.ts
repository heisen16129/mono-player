import type {DesktopActionHandler} from '../services/desktopActions';
import type {PlaybackQueueSnapshot} from '../../packages/plugin-contracts/src/playback';
import {usePlayerStore} from '../stores/player';
import {normalizePlaybackErrorMessage} from '../utils/playback';

export function useExternalPlaybackActions({openSettingsView,onQueue}:{openSettingsView:()=>void;onQueue:(snapshot:PlaybackQueueSnapshot)=>void}){
  const player=usePlayerStore();
  async function handleTrayMenuAction(action:string){if(action==='settings')openSettingsView();}
  const handleDesktopLyricsAction:DesktopActionHandler=async(action,service,current)=>{
    if(!current())return;
    try{
      if(typeof action==='object')await service.seek(action.time);
      else if(action==='toggle-play'){
        const playing=await service.isPlaying();if(!current())return;
        if(playing)await service.pause(true);else await service.resume();
      }else{
        const snapshot=await service[action==='next'?'next':'previous']();if(current())onQueue(snapshot);
      }
    }catch(error){if(current())player.error=normalizePlaybackErrorMessage(error,'桌面播放操作失败');}
  };
  return {handleDesktopLyricsAction,handleTrayMenuAction};
}
