import { shallowRef, watch, type Ref } from 'vue';
import type { TrackLyrics } from '../../../types/music';
import { useLyricsParser } from '../../../plugin-host/ui/context';
import type { SubtitleTracks } from '../../lyrics-renderers/appearance';

export function useLyricsSubtitleTracks(bundle:Readonly<Ref<TrackLyrics|null|undefined>>){
 const parser=useLyricsParser();
 const tracks=shallowRef<SubtitleTracks>({});
 watch([()=>bundle.value?.lyrics,parser],async([variants],_,cleanup)=>{
  let active=true;cleanup(()=>{active=false;});tracks.value={};
  const next:SubtitleTracks={};
  await Promise.all((['translation','romanization'] as const).map(async kind=>{
   const variant=variants?.find(item=>kind==='translation'?/^(trans|translation|tlyric|ytrans)$/i.test(item.format):/^(roma|romalrc|romanization|yromalrc)$/i.test(item.format));
   if(!variant||!parser.value)return;
   const format=variant.content.trimStart().startsWith('<')?'ttml':/^y/.test(variant.format)?'yrc':'lrc';
   try{next[kind]=(await parser.value.parse({content:variant.content,format})).lines;}catch{ /* An optional track cannot prevent the original lyrics from playing. */ }
  }));
  if(active)tracks.value=next;
 },{immediate:true});
 return tracks;
}
