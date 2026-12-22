<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { COLOR_LAB_PRESETS, rgbToHsv, hsvToHex, sonicHexRgb, placeFxFloatingPanel, normalizeHexColor } from './colorLab.mjs';

const props = defineProps({
  title: { type: String, required: true },
  color: { type: String, required: true },
  anchor: { type: Object, required: true },
});
const themeText = 'var(--smw-text-primary, CanvasText)';
const emit = defineEmits(['preview', 'commit', 'close']);
const pop = ref();
const closeButton = ref();
const hue = ref(0), saturation = ref(0), brightness = ref(0);
const hexInput = ref('');
let drag;
let committed = normalizeHexColor(props.color).toLowerCase();
function sync(value) {
  const rgb = sonicHexRgb(value, '#000000');
  const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
  hue.value = hsv.h; saturation.value = hsv.s; brightness.value = hsv.v;
  hexInput.value = value.toUpperCase();
}
sync(committed);
const color = computed(() => hsvToHex(hue.value, saturation.value, brightness.value));
const hueColor = computed(() => hsvToHex(hue.value, 1, 1));
function update() {
  hexInput.value = color.value.toUpperCase();
  emit('preview', color.value);
}
function choose() {
  if (color.value.toLowerCase() === committed) return;
  committed = color.value.toLowerCase();
  emit('commit', committed);
}
function preset(value) {
  sync(value);
  update();
  choose();
}
function commitHex() {
  const value = hexInput.value.trim().replace(/^#?([0-9a-f]{6})$/i, '#$1');
  if (/^#[0-9a-f]{6}$/i.test(value)) preset(value);
  else hexInput.value = color.value.toUpperCase();
}
const clamp = v => Math.min(1, Math.max(0, v));
function point(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  saturation.value = clamp((event.clientX - rect.left) / Math.max(1, rect.width));
  brightness.value = 1 - clamp((event.clientY - rect.top) / Math.max(1, rect.height));
  update();
}
function start(event) {
  if (event.button !== 0) return;
  event.currentTarget.focus({ preventScroll: true });
  drag = event.pointerId;
  event.currentTarget.setPointerCapture(drag);
  point(event);
}
function move(event) {
  if (drag === event.pointerId) point(event);
}
function end(event) {
  if (drag !== event.pointerId) return;
  if (event.type === 'pointerup') point(event);
  drag = undefined;
  choose();
}
function keyPoint(event) {
  const step = event.shiftKey ? .05 : .01;
  const direction = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,1], ArrowDown: [0,-1] }[event.key];
  if (!direction) return;
  event.preventDefault();
  saturation.value = clamp(saturation.value + direction[0] * step);
  brightness.value = clamp(brightness.value + direction[1] * step);
  update();
  choose();
}
function position() {
  if (pop.value && props.anchor.isConnected) {
    placeFxFloatingPanel(pop.value, props.anchor.closest('.lyric-color-row') ?? props.anchor, { gap: 12, pad: 14 });
  }
}
function close() {
  choose();
  emit('close');
  if (props.anchor.isConnected) props.anchor.focus({ preventScroll: true });
}
onMounted(async () => {
  await nextTick();
  position();
  closeButton.value?.focus({ preventScroll: true });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, true);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', position);
  window.removeEventListener('scroll', position, true);
});
</script>

<template>
  <Teleport to="body">
    <div class="mr-color-lab-layer" @pointerdown.self="close" @keydown.esc.stop.prevent="close">
      <section ref="pop" class="mono-color-picker-popover" role="dialog" :aria-label="title + '调色板'"
        :style="{ '--lab-color': color, '--lab-hue': hueColor, backgroundColor: 'var(--smw-bg-workspace, var(--smw-bg-panel, Canvas))', color: themeText }">
        <header class="color-lab-head"><span :style="{ color: themeText }">{{ title }}</span><button ref="closeButton" type="button" class="color-lab-close" :style="{ color: themeText }" aria-label="关闭调色板" @click="close">×</button></header>
        <div class="color-lab-sv" tabindex="0" role="group" aria-label="饱和度与亮度，可用方向键调整"
          @keydown="keyPoint" @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end">
          <i class="color-lab-cursor" aria-hidden="true" :style="{ left: saturation * 100 + '%', top: (1 - brightness) * 100 + '%' }" />
        </div>
        <div class="color-lab-row">
          <span class="color-lab-preview" aria-hidden="true" />
          <input class="color-lab-hue" type="range" min="0" max="360" step="1" aria-label="色相" :value="Math.round(hue * 360)"
            @input="hue = $event.target.valueAsNumber / 360; update()" @change="choose">
          <input v-model="hexInput" class="color-lab-hex" :style="{ color: themeText, WebkitTextFillColor: themeText }" type="text" maxlength="7" spellcheck="false" aria-label="十六进制颜色"
            @change="commitHex" @keydown.enter.stop.prevent="commitHex">
        </div>
        <div class="color-lab-presets">
          <button v-for="item in COLOR_LAB_PRESETS" :key="item.color" type="button" :title="item.name" :aria-label="item.name"
            :style="{ '--c': item.color }" @click="preset(item.color)" />
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.mono-color-picker-popover {
  position: fixed;
  left: 50%;
  top: 50%;
  z-index: 1401;
  width: min(330px, calc(100vw - 42px));
  padding: 14px;
  border-radius: 17px;
  border: 1px solid var(--smw-border);
  box-shadow: 0 18px 46px rgba(15, 23, 42, .24);
  transform: translate(-50%, -50%)
}

.color-lab-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  font-size: 11px;
  font-weight: 760;
  letter-spacing: .02em;
}

.color-lab-close {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--smw-border);
  background: var(--smw-bg-hover);
  cursor: pointer
}

.color-lab-sv {
  position: relative;
  height: 150px;
  border-radius: 12px;
  background: linear-gradient(0deg, #000, transparent), linear-gradient(90deg, #fff, var(--lab-hue, #f00));
  border: 0;
  background-repeat: no-repeat;
  cursor: crosshair;
  overflow: hidden
}

.color-lab-cursor {
  position: absolute;
  width: 14px;
  height: 14px;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 1px #000, 0 2px 8px rgba(0, 0, 0, .55);
  transform: translate(-50%, -50%);
  left: 100%;
  top: 0
}

.color-lab-row {
  display: grid;
  grid-template-columns: 34px 1fr 48px;
  align-items: center;
  gap: 8px;
  margin-top: 10px
}

.color-lab-preview {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--lab-color, #f00000);
  border: 1px solid rgba(255, 255, 255, .16);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .18)
}

.color-lab-hue {
  width: 100%;
  height: 12px;
  -webkit-appearance: none;
  appearance: none;
  border-radius: 999px;
  background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  outline: none
}

.color-lab-hue::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid #fff;
  background: var(--lab-hue, #f00);
  box-shadow: 0 2px 10px rgba(0, 0, 0, .5);
  cursor: pointer
}

.color-lab-hex {
  height: 32px;
  border-radius: 9px;
  border: 1px solid var(--smw-border);
  background: var(--smw-bg-input);
  font: 700 11px var(--font-mono);
  text-align: center;
  outline: none
}

.color-lab-presets {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 6px;
  margin-top: 10px
}

.color-lab-presets button {
  height: 24px;
  border-radius: 8px;
  border: 1px solid var(--smw-border);
  background: var(--c, #fff);
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .20)
}

.mr-color-lab-layer{position:fixed;inset:0;z-index:175;--font-mono:ui-monospace,monospace;font:12px system-ui,sans-serif}
.mr-color-lab-layer .mono-color-picker-popover{box-sizing:border-box;width:min(330px,calc(100vw - 28px)) !important;max-height:calc(100dvh - 28px);overflow:auto;transform:none;font:12px system-ui,sans-serif}
.mr-color-lab-layer .color-lab-sv{touch-action:none}
.mr-color-lab-layer .color-lab-cursor{box-sizing:border-box}
.mr-color-lab-layer .color-lab-row{grid-template-columns:34px minmax(0,1fr) 52px}
.mr-color-lab-layer .color-lab-hex{box-sizing:border-box;min-width:0;width:100%;padding:2px}
.mr-color-lab-layer :focus-visible{outline:1px solid var(--smw-button-primary);outline-offset:2px}
</style>
