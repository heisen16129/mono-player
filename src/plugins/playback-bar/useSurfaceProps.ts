import { computed } from 'vue';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePluginService } from '../remote-client/useService';
import { useLyricsViewVisibility } from '../lyrics-page-ui/composables/useLyricsViewVisibility';
import type {} from '../lyrics-page-ui';
export function usePlayerSurfaceProps(){const {activeTrack}=usePlaybackTrack();const {isLyricsOpen}=useLyricsViewVisibility(usePluginService('mono.lyrics-page-ui.presentation'));
 return computed(()=>({activeTrack:activeTrack.value,lyricsOpen:isLyricsOpen.value}));}
