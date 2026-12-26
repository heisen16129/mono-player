<script setup lang="ts">
import {onMounted,onUnmounted,watch} from 'vue';
import FluidCover from '../backgrounds/FluidCover.vue';
import type {Theme} from '../backgrounds/folia/types';
import type {LyricsAppearance} from '../appearance';
const props=defineProps<{coverUrl:string|null;settings:LyricsAppearance;theme:Theme;paused?:boolean;audio?:()=>number[]}>();
const shapes=Array.from({length:15},(_,i)=>({id:i,type:Math.floor(Math.random()*4),x:Math.random()*100,y:Math.random()*100,size:40+Math.random()*100,duration:30+Math.random()*30,delay:Math.random()*5,opacity:.11+Math.random()*.08,reverse:Math.random()>.5,filled:Math.random()<.3,rotation:Math.random()*360}));
const particles=Array.from({length:20},(_,id)=>({id,size:Math.random()*4+1,x:Math.random()*100,y:Math.random()*100,opacity:Math.random()*.3,duration:15+Math.random()*20,delay:Math.random()*10}));
const scale=[.95,.95,.95,.95],faces:HTMLElement[]=[];let frame=0;
function bindFace(index:number,element:unknown){if(element instanceof HTMLElement)faces[index]=element;else delete faces[index];}
function tick(){frame=0;if(props.paused||document.hidden||!props.settings.geometric)return;const values=props.audio?.()??[];for(let i=0;i<4;i++){const value=values[Math.floor([0,.25,.5,.85][i]*values.length)]??0;scale[i]+=(Math.min(1.45,Math.max(.95,.95+(value*255-10)/190*.5))-scale[i])*.2;}faces.forEach((face,i)=>{if(face)face.style.transform='scale('+scale[shapes[i].type]+')';});frame=requestAnimationFrame(tick);}
function schedule(){cancelAnimationFrame(frame);frame=0;if(!props.paused&&!document.hidden&&props.settings.geometric)frame=requestAnimationFrame(tick);}
watch(()=>[props.paused,props.settings.geometric],schedule);
onMounted(()=>{schedule();document.addEventListener('visibilitychange',schedule);});onUnmounted(()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',schedule);});
</script>
<template>
 <div class="common-background" :class="{'geometric-paused':paused}" :style="{backgroundColor:theme.backgroundColor}" aria-hidden="true">
  <div v-if="settings.coverColors" class="fluid" :style="{opacity:settings.coverOpacity}"><FluidCover :source="coverUrl" :theme="theme"/></div>
  <template v-if="settings.geometric">
   <div v-for="shape in shapes" :key="shape.id" class="geometric-drift" :style="{left:shape.x+'%',top:shape.y+'%',width:shape.size+'px',height:shape.size+'px',animationDuration:shape.duration+'s',animationDelay:shape.delay+'s','--geometric-dir':shape.reverse?-1:1,'--geometric-rotate':shape.rotation+'deg'}"><span :ref="el=>bindFace(shape.id,el)" :class="'shape-'+shape.type" :style="{opacity:shape.opacity,transform:'scale('+scale[shape.type]+')',backgroundColor:shape.filled||shape.type>1?theme.secondaryColor:'transparent',borderColor:theme.secondaryColor}"/></div>
   <span v-for="particle in particles" :key="'p'+particle.id" class="geometric-rise" :style="{left:particle.x+'%',top:particle.y+'%',width:particle.size+'px',height:particle.size+'px',backgroundColor:theme.accentColor,animationDuration:particle.duration+'s',animationDelay:particle.delay+'s','--geometric-peak':particle.opacity}"/>
  </template>
  <div v-if="settings.vignette" class="vignette"/>
 </div>
</template>
<style scoped>
@import '../backgrounds/folia/geometric.css';
.common-background,.fluid,.vignette{position:absolute;inset:0;overflow:hidden;pointer-events:none}.geometric-drift,.geometric-rise{position:absolute}.geometric-drift span{display:block;width:100%;height:100%;border:1px solid;transition:color 1s,background-color 1s,border-color 1s}.shape-0,.geometric-rise{border-radius:50%}.shape-2{clip-path:polygon(50% 0,0 100%,100% 100%)}.shape-3{clip-path:polygon(20% 0,0 20%,30% 50%,0 80%,20% 100%,50% 70%,80% 100%,100% 80%,70% 50%,100% 20%,80% 0,50% 30%)}.vignette{background:radial-gradient(ellipse at center,transparent 30%,rgba(0,0,0,.45))}@media(prefers-reduced-motion:reduce){.geometric-drift,.geometric-rise{animation:none}}
</style>
