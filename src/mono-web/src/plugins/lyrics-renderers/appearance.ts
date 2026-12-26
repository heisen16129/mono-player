import {normalizeBackgroundSettings,type BackgroundSettings,type BackgroundMode} from './backgrounds/settings';
import type { CSSProperties } from 'vue';
import type { LyricsBackgroundSettings } from './types/background';
import type { LyricLine } from '../../types/music';

export const fontChoices = [
 {id:'system',name:'系统',family:'system-ui, sans-serif'},
 {id:'sans',name:'无衬线',family:'"Microsoft YaHei", sans-serif'},
 {id:'serif',name:'衬线',family:'"Noto Serif SC", "SimSun", serif'},
 {id:'rounded',name:'圆体',family:'"YouYuan", "Arial Rounded MT Bold", sans-serif'},
 {id:'handwriting',name:'手写',family:'"KaiTi", cursive'},
 {id:'mono',name:'等宽',family:'"Cascadia Code", monospace'},
 {id:'custom',name:'自定义',family:'system-ui'},
] as const;
export type FontChoice = typeof fontChoices[number]['id'];
export type SubtitleSource = 'current'|'next'|'translation'|'romanization';
export interface LyricsAppearance {
 version:1;
 mediaByBackground?: Record<string, LyricsBackgroundSettings>;
 lyricFontSize?:number; lyricFontColor?:string; lyricHighlightColor?:string; lyricGlowColor?:string; useThemeLyricColor?:boolean;
 font:FontChoice; customFont:string; fontScale:number; fontWeight:number|null; opacity:number;
 subtitleEnabled:boolean; subtitleRows:SubtitleSource[]; subtitleOpacity:number; subtitleBackground:boolean;
 subtitleBlur:boolean; subtitleInheritFont:boolean; subtitleFont:FontChoice; subtitleCustomFont:string;
 subtitleWeight:number|null; subtitleScale:number;
 backgroundMode:BackgroundMode | (string & {}); backgroundOptions?: Record<string, Record<string, number>>; backgrounds:BackgroundSettings; vignette:boolean; geometric:boolean; coverColors:boolean; coverOpacity:number;
}
export type LyricsAppearancePatch = Omit<Partial<LyricsAppearance>, 'backgrounds'> & {
 backgrounds?: Partial<BackgroundSettings>;
};
export const defaultAppearance:LyricsAppearance={version:1,font:'system',customFont:'',fontScale:1,fontWeight:null,opacity:1,
 subtitleEnabled:false,subtitleRows:['current','next'],subtitleOpacity:1,subtitleBackground:true,subtitleBlur:true,
 subtitleInheritFont:true,subtitleFont:'system',subtitleCustomFont:'',subtitleWeight:null,subtitleScale:1,
 backgroundMode:'common',backgrounds:normalizeBackgroundSettings(null),vignette:true,geometric:true,coverColors:true,coverOpacity:.75};
const clamp=(v:unknown,min:number,max:number,fallback:number)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(min,v)):fallback;
export function normalizeAppearance(input:unknown):LyricsAppearance{
 const v=input&&typeof input==='object'?input as Record<string,unknown>:{};
 const d=defaultAppearance;
 const font=(key:string,fallback:FontChoice)=>fontChoices.some(f=>f.id===v[key])?v[key] as FontChoice:fallback;
 const text=(key:string)=>typeof v[key]==='string'?(v[key] as string).trim().slice(0,120):'';
 const bool=(key:keyof LyricsAppearance)=>typeof v[key]==='boolean'?v[key] as boolean:d[key] as boolean;
 const weight=(key:string)=>typeof v[key]==='number'?clamp(v[key],100,900,400):null;
 const rows=Array.isArray(v.subtitleRows)?v.subtitleRows.filter(r=>['current','next','translation','romanization'].includes(String(r))).slice(0,3) as SubtitleSource[]:d.subtitleRows;
 if(rows.length>1)rows[0]='current';
 return {...d,
 mediaByBackground: v.mediaByBackground as LyricsAppearance["mediaByBackground"],
 lyricFontSize:typeof v.lyricFontSize==='number'?clamp(v.lyricFontSize,12,72,17):undefined,
 lyricFontColor:typeof v.lyricFontColor==='string'?text('lyricFontColor'):undefined,
 lyricHighlightColor:typeof v.lyricHighlightColor==='string'?text('lyricHighlightColor'):undefined,
 lyricGlowColor:typeof v.lyricGlowColor==='string'?text('lyricGlowColor'):undefined,
 useThemeLyricColor:typeof v.useThemeLyricColor==='boolean'?v.useThemeLyricColor:undefined,
 font:font('font',d.font),customFont:text('customFont'),fontScale:clamp(v.fontScale,.85,1.4,1),fontWeight:weight('fontWeight'),opacity:clamp(v.opacity,.2,1,1),
 subtitleEnabled:bool('subtitleEnabled'),subtitleRows:rows.length?[...rows]:[...d.subtitleRows],subtitleOpacity:clamp(v.subtitleOpacity,.2,1,1),
 subtitleBackground:bool('subtitleBackground'),subtitleBlur:bool('subtitleBlur'),subtitleInheritFont:bool('subtitleInheritFont'),subtitleFont:font('subtitleFont',d.subtitleFont),subtitleCustomFont:text('subtitleCustomFont'),subtitleWeight:weight('subtitleWeight'),subtitleScale:clamp(v.subtitleScale,.85,1.4,1),
 backgroundOptions:v.backgroundOptions as LyricsAppearance['backgroundOptions'],
 backgroundMode:typeof v.backgroundMode==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(v.backgroundMode)?v.backgroundMode:d.backgroundMode,backgrounds:normalizeBackgroundSettings(v.backgrounds),vignette:bool('vignette'),geometric:bool('geometric'),coverColors:bool('coverColors'),coverOpacity:clamp(v.coverOpacity,0,1,.75)};
}
export function fontFamily(font:FontChoice,custom:string){return font==='custom'?`"${custom.replace(/["\\\r\n]/g,'')}", system-ui`:fontChoices.find(f=>f.id===font)!.family;}
export function appearanceStyle(v:LyricsAppearance):CSSProperties{return {
 '--lyrics-font-family':fontFamily(v.font,v.customFont),'--lyrics-font-weight':v.fontWeight??undefined,
 '--lyrics-text-opacity':v.opacity,'--lyrics-font-scale':v.fontScale,
 '--subtitle-font-family':fontFamily(v.subtitleInheritFont?v.font:v.subtitleFont,v.subtitleInheritFont?v.customFont:v.subtitleCustomFont),
 '--subtitle-font-weight':(v.subtitleInheritFont?v.fontWeight:v.subtitleWeight)??400,
};}
export interface SubtitleTracks{translation?:LyricLine[];romanization?:LyricLine[]}
export function subtitleRows(lines:LyricLine[],active:number,settings:LyricsAppearance,tracks:SubtitleTracks={}){
 if(!settings.subtitleEnabled||active<0||active>=lines.length)return [];
 const time=lines[active].time;
 let next=active;
 const rows:{source:SubtitleSource;text:string}[]=[];
 for(const source of settings.subtitleRows){
  let text='';
  if(source==='current')text=lines[active].text;
  else if(source==='next')text=lines[++next]?.text??'';
  else if(time!==null){const track=tracks[source];text=track?.find(l=>l.time!==null&&Math.abs(l.time-time)<.25)?.text??'';}
  if(/[\p{L}\p{N}]/u.test(text)&&!rows.some(r=>r.text===text))rows.push({source,text});
 }
 return rows;
}
