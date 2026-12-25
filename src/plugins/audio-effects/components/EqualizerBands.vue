<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
const props = defineProps<{ gains: number[]; compact?: boolean }>();
const emit = defineEmits<{ change: [index: number, value: number] }>();
const frequencies = ['31','62','125','250','500','1k','2k','4k','8k','16k'];
const curve = computed(() => {
  const points = props.gains.map((gain, index) => ({ x: (index + .5) * 100, y: (12 - gain) / 24 * 100 }));
  return points.map((point, index) => {
    if (!index) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const middle = (previous.x + point.x) / 2;
    return `C ${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`;
  }).join(' ');
});
</script>

<template>
  <div class="band-box" :class="{compact}">
    <div class="scale"><span>+12 dB</span><span>0</span><span>−12 dB</span></div>
    <div class="chart">
      <div class="values"><output v-for="(gain,index) in gains" :key="index">{{ gain > 0 ? '+' : '' }}{{ gain }}</output></div>
      <div class="stage">
        <svg class="curve" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><line x1="50" x2="950" y1="50" y2="50" class="zero" /><path :d="curve" vector-effect="non-scaling-stroke" /></svg>
        <label v-for="(gain,index) in gains" :key="index" class="fader">
          <span class="gain-fill" :style="{ top: `${Math.min(50,(12-gain)/24*100)}%`, height: `${Math.abs(gain)/24*100}%` }"></span>
          <input type="range" min="-12" max="12" step="0.1" :value="gain" :aria-label="`${frequencies[index]} Hz ${settingsText('effects.gain')}`" @input="emit('change',index,Number(($event.target as HTMLInputElement).value))">
        </label>
      </div>
      <div class="frequencies"><span v-for="frequency in frequencies" :key="frequency">{{ frequency }}</span></div>
    </div>
    <span class="unit">Hz</span>
  </div>
</template>

<style scoped>
.band-box.compact { padding: 10px 8px; }
.compact :is(.values, .frequencies) { font-size: calc(var(--smw-text-caption-size, 12px) - 2px); }
.compact .scale, .compact .unit { display: none; }
.compact .stage { height: 112px; }
.band-box { display:flex; position:relative; padding:16px 44px 14px 20px; background:var(--smw-bg-panel); border:1px solid var(--smw-border-soft); border-radius:14px; color:var(--smw-text-secondary); font:var(--smw-font-caption); font-variant-numeric:tabular-nums; }
.scale { width:46px; flex-shrink:0; display:flex; flex-direction:column; justify-content:space-between; padding:22px 0 22px; }
.chart { flex:1; min-width:0; }
.values,.frequencies { display:grid; grid-template-columns:repeat(10,minmax(0,1fr)); text-align:center; }
.values { margin-bottom:8px; }
.frequencies { margin-top:8px; }
.stage { height:236px; display:grid; grid-template-columns:repeat(10,minmax(0,1fr)); position:relative; }
.curve { position:absolute; inset:8px 0; width:100%; height:calc(100% - 16px); overflow:visible; pointer-events:none; }
.curve path { fill:none; stroke:var(--accent,var(--smw-button-primary)); stroke-width:1.5; opacity:.65; }
.zero { stroke:var(--smw-border); stroke-width:1; vector-effect:non-scaling-stroke; }
.fader { display:flex; justify-content:center; position:relative; }
.fader:before { content:''; position:absolute; top:8px; bottom:8px; width:4px; border-radius:4px; background:var(--smw-border); }
.gain-fill { position:absolute; width:4px; background:var(--accent,var(--smw-button-primary)); pointer-events:none; transform-origin:center; }
/* The inner travel area matches the native thumb center (8px inset). */
.fader { margin:8px 0; }
.fader input { position:absolute; top:-8px; height:calc(100% + 16px); width:24px; margin:0; padding:0; appearance:none; writing-mode:vertical-lr; direction:rtl; background:transparent; cursor:pointer; }
.fader:before { top:0; bottom:0; }
.fader input::-webkit-slider-runnable-track { width:4px; background:transparent; }
.fader input::-webkit-slider-thumb { appearance:none; width:16px; height:16px; border:0; border-radius:50%; background:var(--smw-text-primary); margin-left:-6px; }
.fader input:focus-visible { outline:2px solid var(--accent,var(--smw-button-primary)); outline-offset:3px; }
.unit { position:absolute; right:22px; bottom:14px; }
@media(max-width:620px) { .band-box{padding-right:20px;padding-left:10px}.scale{width:38px}.stage{height:180px}.unit{right:5px} }
</style>
