<script setup lang="ts">
import { computed } from 'vue';
import type { NomandBackgroundTuning } from './folia/types';
import { nominalLensMap, transferSteps, webEffectGeometry } from './webWallpaperEffects';

const props = defineProps<{ id: string; tuning: NomandBackgroundTuning }>();
const geometry = computed(() => webEffectGeometry(props.tuning));
const dot = computed(() => props.tuning.effect === 'halftone-dots');
const original = computed(() => dot.value ? props.tuning.halftoneDotsOriginalColors : props.tuning.originalColors);
const invert = computed(() => dot.value ? props.tuning.halftoneDotsInverted : props.tuning.inverted);
const table = computed(() => transferSteps(dot.value ? 2 : props.tuning.colorSteps, invert.value));
const lensMap = computed(() => props.tuning.effect === 'lens-distortion' ? nominalLensMap(props.tuning.lensDistortionSpread) : '');
</script>

<template>
  <svg class="filter-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      <filter :id="id" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <template v-if="(tuning.effect === 'dithering' || dot) && geometry">
          <feColorMatrix in="SourceGraphic" type="saturate" :values="original ? '1' : '0'" result="base" />
          <feImage :href="geometry.url" x="0" y="0" :width="geometry.width" :height="geometry.height" result="tile" />
          <feTile in="tile" result="pattern" />
          <feComposite in="base" in2="pattern" operator="arithmetic" k1="0"
            :k2="dot ? 1 + tuning.halftoneDotsContrast : 1"
            :k3="dot ? .54 : 1 / Math.max(2, tuning.colorSteps)"
            :k4="dot ? -.27 - tuning.halftoneDotsContrast * .5 : -.5 / Math.max(2, tuning.colorSteps)"
            result="screened" />
          <feComponentTransfer in="screened">
            <feFuncR type="discrete" :tableValues="table" />
            <feFuncG type="discrete" :tableValues="table" />
            <feFuncB type="discrete" :tableValues="table" />
          </feComponentTransfer>
        </template>
        <template v-else-if="tuning.effect === 'fluted-glass' && geometry">
          <feImage :href="geometry.url" x="0" y="0" :width="geometry.width" :height="geometry.height" result="rib" />
          <feTile in="rib" result="map" />
          <feGaussianBlur in="SourceGraphic" :stdDeviation="tuning.flutedGlassBlur * 8" result="soft" />
          <feDisplacementMap in="soft" in2="map" :scale="tuning.flutedGlassDistortion * 26" xChannelSelector="R" yChannelSelector="G" />
        </template>
        <template v-else-if="tuning.effect === 'paper-texture'">
          <feTurbulence type="fractalNoise" :baseFrequency="(0.1 + tuning.paperTextureFiber * .45) + ' ' + (.08 + tuning.paperTextureRoughness * .65)"
            :numOctaves="1 + Math.round(tuning.paperTextureRoughness * 3)" seed="6" result="fiber" />
          <feColorMatrix in="fiber" type="saturate" values="0" result="texture" />
          <feComposite in="SourceGraphic" in2="texture" operator="arithmetic"
            :k1="tuning.paperTextureContrast * 1.25" :k2="1 - tuning.paperTextureContrast * .6"
            :k3="tuning.paperTextureRoughness * .24" :k4="-tuning.paperTextureRoughness * .12" />
        </template>
        <template v-else-if="tuning.effect === 'lens-distortion' && lensMap">
          <feImage :href="lensMap" x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" :scale="tuning.lensDistortionBulge * 145" xChannelSelector="R" yChannelSelector="G" result="lens" />
          <feColorMatrix in="lens" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
          <feColorMatrix in="lens" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
          <feColorMatrix in="lens" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
          <feDisplacementMap in="red" in2="map" :scale="tuning.lensDistortionDispersion * 12" xChannelSelector="R" yChannelSelector="G" result="r" />
          <feDisplacementMap in="blue" in2="map" :scale="-tuning.lensDistortionDispersion * 12" xChannelSelector="R" yChannelSelector="G" result="b" />
          <feBlend in="r" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </template>
      </filter>
    </defs>
  </svg>
</template>

<style scoped>
.filter-defs { position: absolute; pointer-events: none; }
</style>
