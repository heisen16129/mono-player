import { settingsText } from '../../ui-language/settingsText';
import type { AudioEffects, EqualizerSettings } from '../services/equalizer';
export const neutralEffects = (): AudioEffects => ({ highpass:20,lowpass:20000,drive:0,crush:0,wow:0,noise:0,width:1,space:0,punch:0 });
const sound = (name:string,gains:number[],effects:Partial<AudioEffects>={}) => ({name,gains,effects:{...neutralEffects(),...effects}});
// Frequency curves and effect values follow the Folia reference; DSP is implemented by Mono.
export const presets = [
 sound('水平',[0,0,0,0,0,0,0,0,0,0]),
 sound('Lo-Fi',[-4,-2,0,2,3,2,0,-3,-7,-10],{highpass:90,lowpass:6000,drive:.28,crush:.45,wow:.32,noise:.22,width:.7,space:.16,punch:.4}),
 sound('收音机',[-12,-8,-3,2,4,4,2,-3,-8,-12],{highpass:420,lowpass:3800,drive:.42,crush:.3,wow:.1,noise:.2,width:.12,punch:.6}),
 sound('大厅',[1,1,0,0,0,0,1,1,1,0],{lowpass:16000,width:1.3,space:.55,punch:.15}),
 sound('人声',[-2,-1,0,2,4,4,3,1,0,-1],{highpass:110,width:.9,space:.08,punch:.35}),
 sound('低音增强',[6,5,3,1,0,-1,-1,0,1,2],{drive:.1,width:1.15,punch:.45}),
];
export const controls: {key:keyof AudioEffects;name:string;min:number;max:number;noise?:boolean;log?:boolean}[] = [
 {key:'highpass',name:'低频截止',min:20,max:2000,log:true}, {key:'lowpass',name:'高频截止',min:500,max:20000,log:true},
 {key:'drive',name:'饱和失真',min:0,max:1}, {key:'crush',name:'比特降质',min:0,max:1,noise:true},
 {key:'wow',name:'抖晃',min:0,max:1}, {key:'noise',name:'黑胶噪声',min:0,max:1,noise:true},
 {key:'width',name:'立体声宽度',min:0,max:2}, {key:'space',name:'空间混响',min:0,max:1}, {key:'punch',name:'动态压缩',min:0,max:1},
];
export function selectedEqualizerName(settings: EqualizerSettings) {
 if (settings.mode?.trim()) return settings.mode;
 return presets.find(p => p.gains.every((gain,index) => gain === settings.gains[index]) && controls.every(c => p.effects[c.key] === (settings.effects ?? neutralEffects())[c.key]))?.name ?? '自定义 1';
}

export function validatePluginPreset(value: unknown): {name:string;gains:number[];effects:AudioEffects} | null {
 if(!value||typeof value!=='object')return null;
 const preset=value as {name?:unknown;gains?:unknown;effects?:unknown};
 if(typeof preset.name!=='string'||!preset.name.trim()||preset.name.trim().length>60)return null;
 if(!Array.isArray(preset.gains)||preset.gains.length!==10||!preset.gains.every(g=>typeof g==='number'&&Number.isFinite(g)&&Math.abs(g)<=12))return null;
 if(preset.effects!==undefined&&(!preset.effects||typeof preset.effects!=='object'||Array.isArray(preset.effects)))return null;
 const supplied=(preset.effects??{}) as Record<string,unknown>;
 if(Object.keys(supplied).some(key=>!controls.some(c=>c.key===key)))return null;
 const effects={...neutralEffects(),...supplied} as AudioEffects;
 if(!controls.every(c=>typeof effects[c.key]==='number'&&Number.isFinite(effects[c.key])&&effects[c.key]>=c.min&&effects[c.key]<=c.max))return null;
 return {name:preset.name.trim(),gains:[...preset.gains],effects};
}

const presetLabels: Record<string, string> = { "水平": 'flat', "收音机": 'radio', "大厅": 'hall', "人声": 'vocals', "低音增强": 'bass' };
export function displayEqualizerPreset(name: string) {
  const builtin = presetLabels[name];
  if (builtin) return settingsText('effects.' + builtin);
  const custom = /^自定义 ([1-9][0-9]*)$/.exec(name);
  return custom ? settingsText('effects.preset.custom') + ' ' + custom[1] : name;
}
