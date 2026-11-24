import {computed} from 'vue';
import type {Track} from '../types/music';
export function useOnlineQualityRefresh({activePlaybackTrack}:{activePlaybackTrack:{readonly value:Track|null}}){
 const quality=computed(()=>activePlaybackTrack.value?.quality);
 return {onlinePlaybackQuality:computed(()=>quality.value?.actualQuality??''),onlinePlaybackQualityOptions:computed(()=>quality.value?.options??[])};
}
