import { desktopLyricsReadyRevision } from '../playback/desktopActions';
import { useLyricsColors } from '../lyrics-renderers/composables/useLyricsColors';
import type {CorePlayback} from '../../../packages/plugin-contracts/src/playback';
import {createDesktopPresentationPublisher} from './services/desktopPresentation';
import { onScopeDispose,watch } from 'vue';
import type { Track, TrackLyricVariant } from '../../types/music';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface DesktopLyricsSettings {
  useThemeLyricColor: boolean;
  lyricFontColor: string;
}

interface UseDesktopLyricsSyncOptions {
  playbackService:()=>CorePlayback|undefined;
  activeTrack: ReadonlyRefValue<Track | null>;
  playbackLyricVariant: ReadonlyRefValue<TrackLyricVariant | null | undefined>;
  playbackTime: ReadonlyRefValue<number>;
  isAudioPlaying: ReadonlyRefValue<boolean>;
  settings: ReadonlyRefValue<DesktopLyricsSettings>;
  theme: ReadonlyRefValue<string>;
}

export function useDesktopLyricsSync({
  playbackService,
  activeTrack,
  playbackLyricVariant,
  playbackTime,
  isAudioPlaying,
  settings,
  theme,
}: UseDesktopLyricsSyncOptions) {
  const publisher=createDesktopPresentationPublisher(playbackService);
  let timer:ReturnType<typeof setTimeout>|undefined;
  let disposed=false;
  onScopeDispose(()=>{disposed=true;clearTimeout(timer);publisher.stop();});

  const { highlight, glow } = useLyricsColors();

  async function broadcastCurrentDesktopLyricsState() {
    if(disposed)return;
    await publisher.clock({currentTime:playbackTime.value,isPlaying:isAudioPlaying.value});
  }

  watch(desktopLyricsReadyRevision, () => { void broadcastCurrentDesktopLyricsState(); });

  function scheduleClock(){
    if(disposed || timer!==undefined)return;
    timer=setTimeout(()=>{timer=undefined;if(!disposed)void broadcastCurrentDesktopLyricsState();},100);
  }
  watch(()=>[activeTrack.value,playbackLyricVariant.value,settings.value.useThemeLyricColor,settings.value.lyricFontColor,highlight.value,glow.value,theme.value] as const,()=>{
    const track=activeTrack.value;
    void publisher.content({track:track?{id:track.id,path:track.path,title:track.title,artist:track.artist,album:track.album,duration:track.duration,artwork:track.artwork}:null,
      lyricContent:playbackLyricVariant.value?.content??null,lyricFormat:playbackLyricVariant.value?.format??null,lyricColor:highlight.value,lyricGlowColor:glow.value},{currentTime:playbackTime.value,isPlaying:isAudioPlaying.value});
    scheduleClock();
  },{immediate:true});
  watch(()=>[playbackTime.value,isAudioPlaying.value,playbackService()] as const,scheduleClock,{immediate:true});

}
