<script setup lang="ts">
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { fontChoices, type LyricsAppearance, type SubtitleSource, type FontChoice } from '../../lyrics-renderers/appearance';
const {settings}=useLyricsAppearance();
defineProps<{save:(patch:Partial<LyricsAppearance>)=>void}>();
const sources=[{id:'current',name:'当前歌词'},{id:'next',name:'下一句'},{id:'translation',name:'翻译'},{id:'romanization',name:'罗马音'}] as const;
function rows(count:number):SubtitleSource[]{const next=[...settings.value.subtitleRows];if(count===1)return [next.find(r=>r==='translation'||r==='romanization')??'current'];next[0]='current';while(next.length<count)next.push(next.includes('next')?'translation':'next');return next.slice(0,count);}
</script>
<template>
 <div class="shared-settings">
  <h3>底部字幕</h3><div class="setting-group">
   <label class="setting-row"><span>显示底部字幕</span><input type="checkbox" :checked="settings.subtitleEnabled" @change="save({subtitleEnabled:($event.target as HTMLInputElement).checked})"></label>
   <template v-if="settings.subtitleEnabled">
    <label class="setting-row"><span>字幕行数</span><select :value="settings.subtitleRows.length" @change="save({subtitleRows:rows(Number(($event.target as HTMLSelectElement).value))})"><option :value="1">一行</option><option :value="2">两行</option><option :value="3">三行</option></select></label>
    <label v-for="(source,i) in settings.subtitleRows" :key="i" class="setting-row"><span>第 {{i+1}} 行</span><select :value="source" :disabled="settings.subtitleRows.length>1&&i===0" @change="save({subtitleRows:settings.subtitleRows.map((r,j)=>i===j?($event.target as HTMLSelectElement).value as SubtitleSource:r)})"><option v-for="choice in sources.filter(s=>settings.subtitleRows.length===1?s.id!=='next':i===0?s.id==='current':s.id!=='current')" :key="choice.id" :value="choice.id">{{choice.name}}</option></select></label>
    <label class="setting-row"><span>字幕透明度 <small>{{Math.round(settings.subtitleOpacity*100)}}%</small></span><input type="range" min=".2" max="1" step=".05" :value="settings.subtitleOpacity" @input="save({subtitleOpacity:Number(($event.target as HTMLInputElement).value)})"></label>
    <label class="setting-row"><span>字幕背景</span><input type="checkbox" :checked="settings.subtitleBackground" @change="save({subtitleBackground:($event.target as HTMLInputElement).checked})"></label>
    <label class="setting-row"><span>模糊下一句歌词</span><input type="checkbox" :checked="settings.subtitleBlur" @change="save({subtitleBlur:($event.target as HTMLInputElement).checked})"></label>
   </template>
  </div>
  <p class="notice">翻译和罗马音需要歌词源提供对应轨道；缺少的内容自动隐藏，不会重复显示原文。</p>
  <h3>字幕字体</h3><div class="setting-group">
   <label class="setting-row"><span>继承歌词字体</span><input type="checkbox" :checked="settings.subtitleInheritFont" @change="save({subtitleInheritFont:($event.target as HTMLInputElement).checked})"></label>
   <template v-if="!settings.subtitleInheritFont">
    <label class="setting-row"><span>字幕字体</span><select :value="settings.subtitleFont" @change="save({subtitleFont:($event.target as HTMLSelectElement).value as FontChoice})"><option v-for="font in fontChoices" :key="font.id" :value="font.id">{{font.name}}</option></select></label>
    <label v-if="settings.subtitleFont==='custom'" class="setting-row"><span>系统字体名称</span><input :value="settings.subtitleCustomFont" @change="save({subtitleCustomFont:($event.target as HTMLInputElement).value})"></label>
    <label class="setting-row"><span>字重自动</span><input type="checkbox" :checked="settings.subtitleWeight===null" @change="save({subtitleWeight:($event.target as HTMLInputElement).checked?null:400})"></label>
    <label v-if="settings.subtitleWeight!==null" class="setting-row"><span>字幕字重 <small>{{settings.subtitleWeight}}</small></span><input type="range" min="100" max="900" step="10" :value="settings.subtitleWeight" @input="save({subtitleWeight:Number(($event.target as HTMLInputElement).value)})"></label>
   </template>
   <label class="setting-row"><span>字幕缩放 <small>{{Math.round(settings.subtitleScale*100)}}%</small></span><input type="range" min=".85" max="1.4" step=".05" :value="settings.subtitleScale" @input="save({subtitleScale:Number(($event.target as HTMLInputElement).value)})"></label>
  </div>
 </div>
</template>
<style scoped>@import './lyricsSharedSettings.css';</style>
