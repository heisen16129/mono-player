import {DEFAULT_LATENT_BACKGROUND_TUNING,DEFAULT_MONET_BACKGROUND_TUNING,DEFAULT_NOMAND_BACKGROUND_TUNING,DEFAULT_SORA_BACKGROUND_TUNING} from './folia/types';
import type { LyricsBackgroundSource } from '../types/background';
export const backgroundModes=[{id:'home',name:'跟随主页'},{id:'common',name:'通用'},{id:'monet',name:'莫奈'},{id:'nomand',name:'漫游'},{id:'latent',name:'隐现'},{id:'sora',name:'空'}] as const;
export type BackgroundMode=typeof backgroundModes[number]['id'];
export const tuningDefaults={latent:DEFAULT_LATENT_BACKGROUND_TUNING,monet:DEFAULT_MONET_BACKGROUND_TUNING,nomand:DEFAULT_NOMAND_BACKGROUND_TUNING,sora:DEFAULT_SORA_BACKGROUND_TUNING};
export type TuningMode=keyof typeof tuningDefaults;
export interface Field{key:string;label:string;min?:number;max?:number;step?:number;options?:{value:string;label:string}[];effect?:string}
const options=(pairs:string[][])=>pairs.map(([value,label])=>({value,label}));
const backgroundSourceOptions=options([['cover-derived','封面'],['uploaded-global','自定义'],['color','纯色'],['wallpaper','Wallpaper Engine']]);
export function foliaMediaSource(mode: string, settings: BackgroundSettings, wallpaperProjectId: string): LyricsBackgroundSource | undefined {
 const source = mode === 'monet' ? settings.monet.backgroundSource
  : mode === 'nomand' ? settings.nomand.imageSource
  : mode === 'sora' ? settings.sora.backgroundSource : undefined;
 if (source === 'color' || (source === 'wallpaper' && wallpaperProjectId)) return source;
 if (mode === 'sora' && source === 'cover-derived') return 'cover';
 if (mode === 'sora' && source === 'uploaded-global') return 'media';
}
export const fields:Record<TuningMode,Field[]>={
 latent:[{key:'displayMode',label:'显示模式',options:options([['both','混合'],['mesh','网格渐变'],['dithering','抖动纹理']])},{key:'colorSource',label:'颜色来源',options:options([['cover-theme','封面与主题'],['cover-only','仅封面']])},{key:'dynamicOnlyInPlayer',label:'仅在播放页动态'},{key:'enhancedBeatResponse',label:'增强节拍响应'},{key:'ditheringSpeed',label:'纹理基础速度',min:0,max:2,step:.1},{key:'ditheringAudioSpeed',label:'纹理音频速度',min:0,max:2,step:.1},{key:'ditheringSize',label:'纹理大小',min:.5,max:8,step:.25},{key:'ditheringOpacity',label:'纹理不透明度',min:0,max:1,step:.05},{key:'meshSpeed',label:'渐变基础速度',min:0,max:2,step:.1},{key:'meshAudioSpeed',label:'渐变音频速度',min:0,max:2,step:.1},{key:'meshDistortion',label:'渐变扭曲',min:0,max:2,step:.05},{key:'meshSwirl',label:'渐变旋转',min:0,max:1,step:.05},{key:'overlayEnabled',label:'可读性遮罩'},{key:'overlayOpacity',label:'遮罩不透明度',min:0,max:1,step:.05}],
 monet:[{key:'backgroundSource',label:'背景来源',options:backgroundSourceOptions},{key:'backgroundLayout',label:'背景布局',options:options([['full-overlay','全屏覆盖'],['half-pane-gradient','半屏渐隐']])},{key:'backgroundHalfPaneOffsetX',label:'半屏横向偏移',min:-40,max:40,step:2},{key:'backgroundBlurPx',label:'模糊',min:0,max:60,step:2},{key:'backgroundSaturation',label:'饱和度',min:0,max:2,step:.05},{key:'backgroundGrayscale',label:'灰度',min:0,max:1,step:.02},{key:'backgroundOverlayOpacity',label:'遮罩不透明度',min:0,max:1,step:.02},{key:'backgroundWash',label:'染色强度',min:0,max:1,step:.02},{key:'backgroundWashColorMode',label:'染色来源',options:options([['theme','主题'],['cover','封面'],['custom','自定义'],['none','无']])},{key:'backgroundWashCustomColor',label:'染色颜色'},{key:'backgroundDriftEnabled',label:'背景漂移'},{key:'backgroundDriftStrength',label:'漂移强度',min:0,max:1,step:.05},{key:'backgroundStreaksEnabled',label:'竖向纹理'}],
 nomand:[{key:'imageSource',label:'背景来源',options:backgroundSourceOptions},{key:'effect',label:'图像效果',options:options([['dithering','像素抖动'],['fluted-glass','长虹玻璃'],['paper-texture','纸张纹理'],['halftone-dots','半调网点'],['lens-distortion','镜头畸变']])},{key:'ditheringType',label:'抖动矩阵',options:options([['2x2','2 × 2'],['4x4','4 × 4'],['8x8','8 × 8']]),effect:'dithering'},{key:'size',label:'像素大小',min:.5,max:20,step:.5,effect:'dithering'},{key:'colorSteps',label:'颜色级数',min:1,max:7,step:1,effect:'dithering'},{key:'originalColors',label:'保留原色',effect:'dithering'},{key:'inverted',label:'反色',effect:'dithering'},{key:'flutedGlassSize',label:'玻璃尺寸',min:0,max:1,step:.01,effect:'fluted-glass'},{key:'flutedGlassDistortion',label:'玻璃扭曲',min:0,max:1,step:.01,effect:'fluted-glass'},{key:'flutedGlassBlur',label:'玻璃模糊',min:0,max:1,step:.01,effect:'fluted-glass'},{key:'paperTextureContrast',label:'纸张对比度',min:0,max:1,step:.01,effect:'paper-texture'},{key:'paperTextureRoughness',label:'粗糙度',min:0,max:1,step:.01,effect:'paper-texture'},{key:'paperTextureFiber',label:'纸张纤维',min:0,max:1,step:.01,effect:'paper-texture'},{key:'halftoneDotsSize',label:'网点尺寸',min:.1,max:1,step:.01,effect:'halftone-dots'},{key:'halftoneDotsRadius',label:'网点半径',min:.1,max:2,step:.05,effect:'halftone-dots'},{key:'halftoneDotsContrast',label:'网点对比度',min:0,max:1,step:.01,effect:'halftone-dots'},{key:'halftoneDotsOriginalColors',label:'保留原色',effect:'halftone-dots'},{key:'halftoneDotsInverted',label:'反色',effect:'halftone-dots'},{key:'lensDistortionSpread',label:'镜头扩散',min:0,max:1,step:.01,effect:'lens-distortion'},{key:'lensDistortionBulge',label:'镜头凸度',min:-1,max:1,step:.01,effect:'lens-distortion'},{key:'lensDistortionDispersion',label:'色散',min:0,max:1,step:.01,effect:'lens-distortion'},{key:'overlayEnabled',label:'可读性遮罩'},{key:'overlayOpacity',label:'遮罩不透明度',min:0,max:1,step:.05}],
 sora:[
  {key:'backgroundSource',label:'背景来源',options:[{value:'empty',label:'空白'},...backgroundSourceOptions]},
  {key:'blank',label:'纯色背景 · 关闭星空'},
 ],
};
export interface UrlItem{id:string;url:string;note:string}
export interface BackgroundSettings{latent:typeof DEFAULT_LATENT_BACKGROUND_TUNING;monet:typeof DEFAULT_MONET_BACKGROUND_TUNING;nomand:typeof DEFAULT_NOMAND_BACKGROUND_TUNING;sora:typeof DEFAULT_SORA_BACKGROUND_TUNING;urls:UrlItem[];selectedUrl:string|null}
export function normalizeUrl(value:unknown){if(typeof value!=='string'||!value.trim()||value.length>2048)return null;try{const url=new URL(value.includes('://')?value.trim():`https://${value.trim()}`);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
export function normalizeBackgroundSettings(input:unknown):BackgroundSettings{
 const value=input&&typeof input==='object'?input as Record<string,unknown>:{};
 const result={} as Record<string,unknown>;
 for(const mode of Object.keys(tuningDefaults) as TuningMode[]){
  const source=value[mode]&&typeof value[mode]==='object'?value[mode] as Record<string,unknown>:{};
  result[mode]=Object.fromEntries(Object.entries(tuningDefaults[mode]).map(([key,fallback])=>{
   const raw=source[key],field=fields[mode].find(f=>f.key===key)!;
   let selected:unknown=fallback;
   if(typeof fallback==='boolean'&&typeof raw==='boolean')selected=raw;
   if(typeof fallback==='number'&&typeof raw==='number'&&Number.isFinite(raw))selected=Math.min(field.max!,Math.max(field.min!,raw));
   if(typeof raw==='string'&&(field.options?.some(o=>o.value===raw)||key==='backgroundWashCustomColor'&&/^#[a-f\d]{6}$/i.test(raw)))selected=raw;
   return [key,selected];
  }));
 }
 const ids=new Set<string>();
 result.urls=(Array.isArray(value.urls)?value.urls:[]).slice(0,20).flatMap(raw=>{const url=normalizeUrl(raw?.url);if(!url||typeof raw?.id!=='string'||!raw.id||raw.id.length>80||ids.has(raw.id))return [];ids.add(raw.id);return [{id:raw.id,url,note:typeof raw.note==='string'?raw.note.slice(0,120):url}];});
 result.selectedUrl=typeof value.selectedUrl==='string'&&ids.has(value.selectedUrl)?value.selectedUrl:null;
 return result as unknown as BackgroundSettings;
}
