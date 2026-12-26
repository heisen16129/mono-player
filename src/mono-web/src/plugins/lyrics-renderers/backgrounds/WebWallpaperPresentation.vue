<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import type { LyricsRendererBackgroundContext } from '../types/lyricsRenderer';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { useBackgroundTheme } from './useBackgroundTheme';
import { buildMonetDriftTrack } from './folia/monetBackgroundDrift';
import NomandWebFilter from './NomandWebFilter.vue';
import { webEffectGeometry, webPaperGrain } from './webWallpaperEffects';

const props = defineProps<{
  background: LyricsRendererBackgroundContext;
  coverUrl?: string | null;
  interactive: boolean;
  paused: boolean;
}>();
const theme = useBackgroundTheme();
const id = 'nomand-web-' + useId();
const drift = ref<HTMLElement>();
const reduced = ref(false);
let preference: MediaQueryList | undefined;
function updatePreference() { reduced.value = preference?.matches ?? false; }
onMounted(() => {
  preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  updatePreference();
  preference.addEventListener('change', updatePreference);
});
onUnmounted(() => preference?.removeEventListener('change', updatePreference));

const monet = computed(() => props.interactive ? undefined : props.background.monetTuning);
const nomand = computed(() => props.interactive ? undefined : props.background.nomandTuning);
const nomandTexture = computed(() => {
  const t = nomand.value;
  if (!t) return undefined;
  if (t.effect === 'paper-texture') return {
    backgroundImage: 'url("' + webPaperGrain(t.paperTextureFiber, t.paperTextureRoughness) + '")',
    opacity: .2 + .6 * t.paperTextureRoughness,
    mixBlendMode: 'overlay' as const,
  };
  if (t.effect === 'fluted-glass') {
    const width = 5 + 28 * t.flutedGlassSize;
    return {
      backgroundImage: 'repeating-linear-gradient(90deg, #fff4 0px, transparent ' + width * .22
        + 'px, #0005 ' + width * .57 + 'px, transparent ' + width + 'px)',
      opacity: t.flutedGlassDistortion * .65,
    };
  }
  if (t.effect !== 'dithering' && t.effect !== 'halftone-dots') return undefined;
  const tile = webEffectGeometry(t);
  if (!tile) return undefined;
  return {
    backgroundImage: 'url("' + tile.url + '")',
    backgroundSize: tile.width + 'px ' + tile.height + 'px',
    opacity: t.effect === 'dithering' ? .3 + .4 / Math.max(2, t.colorSteps) : .32 + t.halftoneDotsContrast * .38,
    mixBlendMode: 'soft-light' as const,
  };
});
const nomandBaseFilter = computed(() => {
  const t = nomand.value;
  if (!t) return '';
  switch (t.effect) {
    case 'dithering': return 'grayscale(' + Number(!t.originalColors) + ') invert(' + Number(t.inverted)
      + ') contrast(' + (1 + 1 / Math.max(2, t.colorSteps)) + ')';
    case 'halftone-dots': return 'grayscale(' + Number(!t.halftoneDotsOriginalColors) + ') invert(' + Number(t.halftoneDotsInverted)
      + ') contrast(' + (1 + t.halftoneDotsContrast * .65) + ')';
    case 'fluted-glass': return 'blur(' + t.flutedGlassBlur * 7 + 'px)';
    case 'paper-texture': return 'contrast(' + (1 + t.paperTextureContrast * .65) + ')';
    case 'lens-distortion': return '';
  }
});
const half = computed(() => monet.value?.backgroundLayout === 'half-pane-gradient');
const coverWash = useArtworkDominantColor(() => props.coverUrl, () => monet.value?.backgroundWashColorMode === 'cover');
const viewport = computed(() => {
  if (props.interactive) return {};
  const t = monet.value;
  const effect = nomand.value?.effect;
  const blur = t?.backgroundBlurPx ?? 0;
  const optical = effect === 'lens-distortion' ? 1 + (nomand.value?.lensDistortionBulge ?? 0) * .13
    : effect === 'fluted-glass' ? 1 + (nomand.value?.flutedGlassDistortion ?? 0) * .08 : 1;
  const scale = props.background.scale * optical * (1 + blur / 500);
  const x = Math.max(0, Math.min(100, props.background.positionX + (t?.backgroundHalfPaneOffsetX ?? 0)));
  return {
    transformOrigin: x + '% ' + props.background.positionY + '%',
    transform: 'scale(' + scale + ')',
    filter: t ? 'blur(' + blur + 'px) saturate(' + t.backgroundSaturation + ') grayscale(' + t.backgroundGrayscale + ')'
      : effect ? (nomandBaseFilter.value + ' url(#' + id + ')').trim() : undefined,
  };
});
const pane = computed(() => half.value && monet.value ? {
  right: (35 - monet.value.backgroundHalfPaneOffsetX * .35) + '%',
  maskImage: 'linear-gradient(90deg, #000 ' + (48 - monet.value.backgroundBlurPx / 3) + '%, #000b 74%, transparent 100%)',
} : {});
const rootStyle = computed(() => props.interactive ? {} : {
  backgroundColor: monet.value || nomand.value ? theme.value.backgroundColor : undefined,
  opacity: props.background.opacity * props.background.windowOpacity,
});
const washColor = computed(() => {
  const t = monet.value;
  if (!t || t.backgroundWashColorMode === 'none') return '';
  if (t.backgroundWashColorMode === 'cover') return coverWash.value || '';
  return t.backgroundWashColorMode === 'custom' ? t.backgroundWashCustomColor : theme.value.accentColor;
});
const gradient = computed(() => 'linear-gradient(90deg, ' + theme.value.accentColor + ', '
  + theme.value.backgroundColor + ' 44%, ' + theme.value.primaryColor + ')');
let animation: Animation | undefined;
watch([drift, () => monet.value?.backgroundDriftEnabled, () => monet.value?.backgroundDriftStrength, reduced],
  ([node, enabled, strength, reducedMotion], _, cleanup) => {
    if (!node || !enabled || !strength || reducedMotion) return;
    const track = buildMonetDriftTrack(strength);
    const current = node.animate(track.keyframes, { duration: track.durationMs, iterations: Infinity, easing: 'linear' });
    animation = current;
    if (props.paused) current.pause();
    cleanup(() => { current.cancel(); if (animation === current) animation = undefined; });
  }, { flush: 'post' });
watch(() => props.paused, paused => { if (paused) animation?.pause(); else animation?.play(); });
</script>

<template>
  <div class="web-wallpaper-presentation" :style="rootStyle">
    <NomandWebFilter v-if="nomand" :id="id" :tuning="nomand" />
    <div class="wallpaper-pane" :class="{ half }" :style="pane">
      <div ref="drift" class="wallpaper-drift">
        <div class="wallpaper-feed" :style="viewport"><slot /></div>
        <div v-if="monet" class="effect-layer wash"
          :style="{ backgroundColor: washColor || theme.accentColor, opacity: washColor ? monet.backgroundWash : 0 }" />
        <div v-if="monet" class="effect-layer"
          :style="{ background: gradient, opacity: monet.backgroundOverlayOpacity }" />
        <div v-if="monet?.backgroundStreaksEnabled" class="effect-layer streaks" />
        <div v-if="nomandTexture" class="effect-layer" :style="nomandTexture" />
      </div>
    </div>
    <div v-if="half" class="effect-layer" :style="{ background: 'linear-gradient(90deg, transparent, ' + theme.backgroundColor + ')' }" />
    <div v-if="nomand?.overlayEnabled" class="effect-layer" :style="{ backgroundColor: theme.backgroundColor, opacity: nomand.overlayOpacity }" />
  </div>
</template>

<style scoped>
.web-wallpaper-presentation, .wallpaper-pane, .wallpaper-drift, .wallpaper-feed, .effect-layer { position: absolute; inset: 0; }
.web-wallpaper-presentation, .wallpaper-pane { overflow: hidden; }
.web-wallpaper-presentation { container-type: inline-size; }
.wallpaper-drift { isolation: isolate; }
.wallpaper-pane.half .wallpaper-drift { width: 100cqw; }
.effect-layer { pointer-events: none; }
.wash { mix-blend-mode: color; transition: opacity 180ms ease-out, background-color 180ms ease-out; }
@media (prefers-reduced-motion: reduce) { .wash { transition: none; } }
.streaks { background: repeating-linear-gradient(90deg, transparent 0 31px, rgb(128 128 128 / .14) 31px 32px); }
</style>
