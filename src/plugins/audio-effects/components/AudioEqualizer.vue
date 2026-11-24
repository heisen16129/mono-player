<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { SlotOutlet } from '../../ui-renderer/renderer';
import EqualizerBands from './EqualizerBands.vue';
import { Pencil, Plus, RotateCcw, X } from '@lucide/vue';
import { useEqualizer, type EqualizerSettings } from '../../../services/equalizer';
const { readEqualizer, saveEqualizer } = useEqualizer();
import { presets, controls, neutralEffects, selectedEqualizerName, validatePluginPreset } from './equalizerModel';
const emit=defineEmits<{close:[]; modeChange:[name:string]}>();
const settings=ref<EqualizerSettings>({enabled:false,gains:Array(10).fill(0),effects:neutralEffects()});
const ready=ref(false),error=ref(''),mode=ref('水平');
const custom=ref([1,2].map(index=>({...structuredClone(presets[0]),name:`自定义 ${index}`})));
const customIndex=computed(()=>custom.value.findIndex(item=>item.name===mode.value));
const editing=ref<number|null>(null),draftName=ref(''),nameInput=ref<HTMLInputElement>();
function persistCustom(){
 try{localStorage.setItem('mono.equalizer.custom',JSON.stringify(custom.value));}catch{error.value='自定义预设保存失败';}
}
async function rename(index:number){
 editing.value=index;draftName.value=custom.value[index].name;
 await nextTick();nameInput.value?.focus();nameInput.value?.select();
}
function finishRename(){
 const index=editing.value;if(index===null)return;
 const name=draftName.value.trim();
 if(!name){error.value='请输入预设名称';return;}
 if(presets.some(item=>item.name===name)||custom.value.some((item,i)=>i!==index&&item.name===name)){error.value='预设名称已存在';return;}
 const selected=customIndex.value===index;
 custom.value[index].name=name;editing.value=null;error.value='';persistCustom();
 if(selected){mode.value=name;void save();}
}
function addCustom(){
 let index=1;while([...presets,...custom.value].some(item=>item.name===`自定义 ${index}`))index++;
 const name=`自定义 ${index}`;
 custom.value.push({name,gains:[...settings.value.gains],effects:{...settings.value.effects}});
 mode.value=name;persistCustom();void save();void rename(custom.value.length-1);
}
function removeCustom(index:number){
 const selected=customIndex.value===index;
 editing.value=null;
 custom.value.splice(index,1);
 persistCustom();
 if(selected)choose(0);
}
let pending=false,saving=false;
watch(mode, name => emit('modeChange', name), { flush: 'sync' });
async function save(){
 pending=true;if(saving)return;saving=true;
 try{while(pending){pending=false;await saveEqualizer({...JSON.parse(JSON.stringify(settings.value)),mode:mode.value});}error.value='';}
 catch(cause){error.value=String(cause);}finally{saving=false;}
}
function remember(){
 if(!custom.value.length)custom.value.push({name:'自定义 1',gains:[...settings.value.gains],effects:{...settings.value.effects}});
 const index=customIndex.value>=0?customIndex.value:0;
 mode.value=custom.value[index].name;
 custom.value[index]={name:mode.value,gains:[...settings.value.gains],effects:{...settings.value.effects}};
 persistCustom();
 void save();
}
function choose(index:number){
 const item=index<6?presets[index]:custom.value[index-6];
 mode.value=item.name;
 settings.value.gains=[...item.gains];settings.value.effects={...item.effects};void save();
}
function applyPluginPreset(value:unknown){
 const preset=validatePluginPreset(value);
 if(!preset){error.value='插件预设参数无效';return;}
 if(!ready.value)return;
 mode.value=`第三方 · ${preset.name}`;
 settings.value.gains=preset.gains;settings.value.effects=preset.effects;void save();
}
function reset(){if(!ready.value||customIndex.value<0)return;settings.value.gains=Array(10).fill(0);settings.value.effects=neutralEffects();remember();}
function effectInput(control:typeof controls[number],event:Event){
 const value=Number((event.target as HTMLInputElement).value);
 settings.value.effects[control.key]=control.log?Math.round(control.min*Math.pow(control.max/control.min,value/1000)):value/100;
 remember();
}
function effectPosition(control:typeof controls[number]){
 const value=settings.value.effects[control.key];return control.log?1000*Math.log(value/control.min)/Math.log(control.max/control.min):value*100;
}
function effectLabel(control:typeof controls[number]){const value=settings.value.effects[control.key];return control.log?(value>=1000?`${(value/1000).toFixed(1)} kHz`:`${value} Hz`):`${Math.round(value*100)}%`;}
onMounted(async()=>{
 try{
  settings.value=await readEqualizer();settings.value.effects={...neutralEffects(),...settings.value.effects};
  const stored=localStorage.getItem('mono.equalizer.custom');
  if(stored){try{const values=JSON.parse(stored);if(Array.isArray(values)&&values.every(v=>Array.isArray(v.gains)&&v.gains.length===10&&v.gains.every((g:unknown)=>typeof g==='number'&&Number.isFinite(g)&&Math.abs(g)<=12)&&controls.every(c=>typeof v.effects?.[c.key]==='number'&&v.effects[c.key]>=c.min&&v.effects[c.key]<=c.max)))custom.value=values.map((v,i)=>({...v,name:typeof v.name==='string'&&v.name.trim()&&!presets.some(p=>p.name===v.name)?v.name:`自定义 ${i+1}`}));}catch{ /* Ignore obsolete custom slots. */ }}
  mode.value=selectedEqualizerName(settings.value);emit('modeChange',mode.value);ready.value=true;
 }catch(cause){error.value=String(cause);}
});
</script>

<template>
 <section class="effects-panel">
  <header><div><h2>音频效果器</h2><p>频段均衡与音频效果</p></div><label class="enable" :class="{loading:!ready}">音频处理已{{settings.enabled?'开启':'关闭'}}<input v-model="settings.enabled" type="checkbox" :disabled="!ready" @change="save"><span class="switch"></span></label><button class="close" aria-label="关闭" @click="emit('close')">×</button></header>
  <fieldset :disabled="!ready">
   <div class="presets">
    <button v-for="(item,index) in presets" :key="item.name" :class="{selected:mode===item.name}" @click="choose(index)">{{item.name}}</button>
    <span class="plugin-presets"><SlotOutlet name="audio-effects.presets" :slot-props="{selectedName:mode,applyPreset:applyPluginPreset}" /></span>
    <span v-for="(item,index) in custom" :key="index" class="custom-preset" :class="{selected:mode===item.name}">
     <input v-if="editing===index" :ref="el=>{if(el)nameInput=el as HTMLInputElement}" v-model="draftName" class="preset-name" aria-label="预设名称" maxlength="30" @keydown.enter.prevent="finishRename" @keydown.esc="editing=null" @blur="finishRename">
     <template v-else><button :title="'双击重命名 '+item.name" @click="choose(presets.length+index)" @dblclick="rename(index)">{{item.name}}</button><button class="rename" :aria-label="'重命名 '+item.name" title="重命名" @click="rename(index)"><Pencil :size="11" /></button><button class="remove" :aria-label="'删除 '+item.name" title="删除预设" @click="removeCustom(index)"><X :size="12" /></button></template>
    </span>
    <button class="add" aria-label="新增自定义预设" title="用当前参数新增预设" @click="addCustom"><Plus :size="15" /></button>
    <button class="reset" :disabled="!ready || customIndex<0" aria-label="重置当前自定义预设" title="重置当前自定义预设" @click="reset"><RotateCcw :size="16" :stroke-width="1.5" /></button>
   </div>
   <h3>频段增益</h3>
   <EqualizerBands :gains="settings.gains" @change="(index, value) => { settings.gains[index] = value; remember(); }" />
   <div class="section-heading"><h3>效果链</h3><span>在频段之后处理</span></div>
   <div class="effect-grid"><label v-for="control in controls" :key="control.key"><span class="effect-label">{{control.name}}<small v-if="control.noise" title="此效果会产生噪声">噪声</small><output>{{effectLabel(control)}}</output></span><input type="range" min="0" :max="control.log?1000:control.max*100" step="1" :value="effectPosition(control)" :aria-label="control.name" @input="effectInput(control,$event)"></label></div>
  </fieldset>
  <p v-if="error" role="alert">{{error}}</p>
 </section>
</template>

<style scoped>
.effects-panel{--accent:var(--smw-button-primary);color:var(--smw-text-primary);background:var(--smw-bg-workspace);border:1px solid var(--smw-border);border-radius:18px;padding:22px 24px 20px;font-family:inherit;color-scheme:inherit}header{display:flex;align-items:flex-start;gap:16px}h2{font-size:16px;margin:0;line-height:22px}header p{margin:2px 0 0;font-size:12px;color:var(--smw-text-secondary)}.enable{margin-left:auto;display:flex;align-items:center;gap:12px;font-size:12px;color:var(--smw-text-secondary);cursor:pointer}.enable input{position:absolute;opacity:0}.switch{width:40px;height:24px;border-radius:20px;background:var(--smw-border);padding:3px;display:block}.switch:after{content:'';display:block;width:18px;height:18px;border-radius:50%;background:var(--smw-bg-workspace);transition:transform .15s}.enable input:checked+.switch{background:var(--accent)}.enable input:checked+.switch:after{transform:translateX(16px)}.enable input:focus-visible+.switch{outline:2px solid var(--smw-text-primary)}.close{border:0;background:none;color:var(--smw-text-secondary);font-size:23px;line-height:24px;cursor:pointer}fieldset{border:0;padding:0;margin:0;min-width:0}button{font:inherit}.presets{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:12px 0 27px}.presets button{border:0;border-radius:8px;padding:6px 12px;background:var(--smw-bg-panel);color:var(--smw-text-secondary);font-size:12px;cursor:pointer}.presets .selected{background:var(--accent);color:var(--smw-button-primary-text, #fff)}.presets .reset{margin-left:auto;display:grid;place-items:center;width:28px;height:28px;background:none;padding:0;color:var(--smw-text-secondary)}.presets .reset:disabled{opacity:.35;cursor:not-allowed}.presets .reset:not(:disabled):hover{background:var(--smw-bg-panel)}h3{font-size:12px;color:var(--smw-text-secondary);margin:0 0 10px;font-weight:600}.section-heading{display:flex;justify-content:space-between;align-items:center;margin:23px 4px 0}.section-heading span{font-size:12px;color:var(--smw-text-muted, var(--smw-text-secondary));margin-bottom:10px}.effect-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px 28px;padding:16px;background:var(--smw-bg-panel);border-radius:14px;border:1px solid var(--smw-border-soft)}.effect-label{display:flex;align-items:center;gap:6px;font-size:12px;margin-bottom:7px}.effect-label small{font-size:10px;line-height:15px;background:var(--smw-bg-selected);border-radius:3px;padding:0 4px;color:var(--smw-text-secondary)}.effect-label output{margin-left:auto;font:11px monospace;color:var(--smw-text-secondary)}.effect-grid input{width:100%;height:4px;display:block;margin:10px 0 2px;accent-color:var(--accent);cursor:pointer}button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:3px}[role=alert]{font-size:12px;color:var(--smw-text-primary)}@media(max-width:620px){.effects-panel{padding:18px 12px}.effect-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.enable{font-size:0;gap:0}.presets{margin-bottom:20px}}
.custom-preset{display:inline-flex;align-items:center;border-radius:8px;background:var(--smw-bg-panel);max-width:100%}.custom-preset.selected{background:var(--accent);color:var(--smw-button-primary-text,#fff)}.custom-preset button{background:none;color:inherit}.custom-preset:not(.selected){color:var(--smw-text-secondary)}.custom-preset .remove{padding:6px;display:grid;place-items:center}.custom-preset .remove:hover{background:var(--smw-bg-selected)}.enable.loading{visibility:hidden}.custom-preset .rename{padding:6px 7px 6px 0;display:grid;place-items:center}.presets .add{display:grid;place-items:center;padding:6px}.preset-name{width:110px;max-width:100%;border:1px solid var(--accent);border-radius:7px;padding:5px 8px;font:inherit;font-size:12px;background:var(--smw-bg-workspace);color:var(--smw-text-primary)}
.plugin-presets{display:contents}.plugin-presets :deep(button){border:0;border-radius:8px;padding:6px 12px;background:var(--smw-bg-panel);color:var(--smw-text-secondary);font:inherit;font-size:12px;cursor:pointer}.plugin-presets :deep(button[aria-pressed=true]){background:var(--accent);color:var(--smw-button-primary-text,#fff)}
</style>
