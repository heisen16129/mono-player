<script setup lang="ts">
import { settingsText } from "../../ui-language/settingsText";
import ThemeBackground from '../../ui-layout/components/ThemeBackground.vue';
import { LyricsHostBackgroundOutlet } from '../../lyrics-background/outlet';
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { sampleCover } from '../sampleCover';
import { matchSubtitleTracks } from '../../lyrics-renderers/subtitleTracks';
import { lyricsBackgroundState } from '../../lyrics-renderers/lyricsBackgroundState';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { LyricsRendererPlugin } from '../../lyrics-renderers/types/lyricsRenderer';
import type { LyricsStyleSnapshot } from '../../../../packages/plugin-contracts/src/lyrics-style';
import { Pause, Play } from '@lucide/vue';
import { currentLyricsContext } from '../../lyrics-renderers/appearanceSession';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
const appearance=useLyricsAppearance();
import { foliaMediaSource } from '../../lyrics-renderers/backgrounds/settings';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { usePlayerStore } from '../../../stores/player';
import { useLyricsColors } from '../../lyrics-renderers/composables/useLyricsColors';
import { useConfiguredBackground } from '../../../composables/useBackgroundResource';
import type { LyricLine } from '../../../types/music';
import type { PluginConfig } from '../../../types/plugin';
const props = defineProps<{coverUrl:string;config:PluginConfig;renderer:LyricsRendererPlugin | null}>();
const previewBox = ref<HTMLElement>();
const playbackViewport = shallowRef({ width: window.innerWidth, height: window.innerHeight });
const previewScale = ref(1);
const viewportStyle = computed(() => ({
 width: `${playbackViewport.value.width}px`,
 height: `${playbackViewport.value.height}px`,
 transform: `scale(${previewScale.value})`,
}));
function measurePreview() {
 const width = window.innerWidth;
 const height = window.innerHeight;
 playbackViewport.value = { width, height };
 if (previewBox.value && width > 0) previewScale.value = previewBox.value.clientWidth / width;
}
onMounted(() => {
 const observer = new ResizeObserver(measurePreview);
 if (previewBox.value) observer.observe(previewBox.value);
 window.addEventListener('resize', measurePreview);
 measurePreview();
 stopMeasuring = () => { observer.disconnect(); window.removeEventListener('resize', measurePreview); };
});
let stopMeasuring: (() => void) | undefined;
onUnmounted(() => stopMeasuring?.());

const player=usePlayerStore();
const configured = computed(() => appearance.mediaFor(appearance.settings.value.backgroundMode));
const backgroundState = computed(() => lyricsBackgroundState(appearance.settings.value, configured.value.wallpaperProjectId));
const realtime=ref(false),paused=ref(false),index=ref(1);
const displayedCover = computed(() => realtime.value ? props.coverUrl || null : sampleCover);
const colors = useLyricsColors(true, { coverOverride: () => displayedCover.value ?? '' });
const sample = computed(() => [settingsText('lyrics.editor.sample.line.1'), settingsText('lyrics.editor.sample.line.2'), settingsText('lyrics.editor.sample.line.3'), settingsText('lyrics.editor.sample.line.4'), settingsText('lyrics.editor.sample.line.5')].map(text => ({ text, time: null })));
const frozen=ref<LyricLine[]>([]),frozenIndex=ref(0);
const lines=computed(()=>paused.value?frozen.value:realtime.value&&currentLyricsContext.value?.lines.length?currentLyricsContext.value.lines:sample.value);
const rendererDrawsBackground = computed(() => (!realtime.value ? lines.value.length > 0 : lines.value.some(line => line.time !== null))
  && !!props.renderer?.ownsConfiguredBackground?.(backgroundState.value));
const active=computed(()=>paused.value?frozenIndex.value:realtime.value?currentLyricsContext.value?.activeLyricIndex??0:index.value);
const foliaSource=computed(()=>foliaMediaSource(appearance.settings.value.backgroundMode,appearance.settings.value.backgrounds,configured.value.wallpaperProjectId));
const background=computed(()=>foliaSource.value?{...configured.value,source:foliaSource.value}:configured.value);
const shared=computed(()=>Boolean(foliaSource.value));
const resource=computed(()=>{const value=background.value;if(!shared.value)return null;if(value.source==='media')return 'media';if(value.source==='wallpaper')return value.wallpaperProjectType==='scene'?'wallpaperPreview':'wallpaperMedia';return null;});
const media=useConfiguredBackground(()=>resource.value,()=>resource.value==='media'?background.value.mediaPath:resource.value==='wallpaperPreview'?background.value.wallpaperPreviewPath:background.value.wallpaperMediaPath||background.value.wallpaperPreviewPath,appearance.whenSaved,()=>background.value.source==='wallpaper'?background.value.wallpaperProjectType!=='video':background.value.mediaKind!=='video',()=>appearance.mediaProfile(appearance.settings.value.backgroundMode));
const coverColor=useArtworkDominantColor(()=>displayedCover.value,()=>shared.value&&background.value.source==='color'&&background.value.colorMode==='cover'&&!background.value.coverColor);
const previewBackground=computed(()=>({...background.value,blur:background.value.source==='wallpaper'?0:background.value.blur,monetTuning:(background.value.source==='wallpaper'||background.value.source==='color')&&appearance.settings.value.backgroundMode==='monet'?appearance.settings.value.backgrounds.monet:undefined,nomandTuning:foliaSource.value&&appearance.settings.value.backgroundMode==='nomand'?appearance.settings.value.backgrounds.nomand:undefined,color:background.value.colorMode==='cover'?background.value.coverColor||coverColor.value||background.value.color:background.value.color,mediaKind:background.value.source==='wallpaper'?(background.value.wallpaperProjectType==='video'?'video' as const:'image' as const):background.value.mediaKind,mediaUrl:media.url.value||null,wallpaperProjectType:background.value.wallpaperProjectType==='scene'?'preview':background.value.wallpaperProjectType}));
const frozenTime = ref(0);
function togglePause(){if(!paused.value){frozenTime.value=currentLyricsContext.value?.currentTime??0;frozen.value=[...lines.value];frozenIndex.value=active.value;}paused.value=!paused.value;}
let timer:ReturnType<typeof setInterval>;
const sampleStartedAt = ref(performance.now());
onMounted(()=>{timer=setInterval(()=>{if(!paused.value&&!realtime.value){index.value=(index.value+1)%sample.value.length;sampleStartedAt.value=performance.now();}},2600);});
onUnmounted(()=>clearInterval(timer));

function readPreview(canReadCover: boolean, _isolated = true): LyricsStyleSnapshot {
  const live = realtime.value ? currentLyricsContext.value : null;
  const settings = appearance.settings.value;
  const activeIndex = Math.max(0, active.value);
  return {
   background: backgroundState.value,
   source: live?.trackSource,
   title: live ? player.currentTrack?.title ?? '' : settingsText('lyrics.editor.sample.title'),
   artist: live ? player.currentTrack?.artist?.join(' / ') ?? '' : settingsText('lyrics.editor.sample.artist'),
   album: live ? player.currentTrack?.album ?? '' : settingsText('lyrics.editor.sample.album'),
   cover: canReadCover ? displayedCover.value : null,
   // Vue can proxy live lyrics. Send plain records across the plugin message port.
   lines: lines.value.map((line: LyricLine, i) => ({
    text: line.text,
    ...(live ? matchSubtitleTracks(line.time, live.subtitleTracks) : {}),
    time: live ? line.time : i * 2.6,
    words: live ? line.words?.map(word => ({ text: word.text, time: word.time, duration: word.duration })) : undefined,
   })),
   currentTime: live ? (paused.value ? frozenTime.value : live.currentTime)
    : activeIndex * 2.6 + (paused.value ? 0 : Math.min(2.5, (performance.now() - sampleStartedAt.value) / 1000)),
   duration: live?.duration ?? sample.value.length * 2.6,
   isPlaying: !paused.value && (live?.isPlaying ?? true),
   liveAudio: !paused.value && live?.isPlaying === true,
   activeLyricIndex: activeIndex,
   lyricTimeOffset: live?.lyricTimeOffset ?? 0,
   typography: {
    fontFamily: String(appearance.style.value['--lyrics-font-family']),
    fontSize: settings.lyricFontSize ?? readSetting('lyricFontSize'),
    fontScale: settings.fontScale, fontWeight: settings.fontWeight, opacity: settings.opacity,
    color: colors.base.value, highlight: colors.highlight.value, glow: colors.glow.value,
   },
  };
}
</script>
<template>
 <div ref="previewBox" class="preview" :class="{'no-animation':config.animation===false,'custom-weight':appearance.settings.value.fontWeight!==null}" :style="{'--preview-ratio': playbackViewport.width / Math.max(1, playbackViewport.height), aspectRatio: playbackViewport.width + ' / ' + playbackViewport.height, ...appearance.style.value,'--lyrics-base-color':colors.base.value,'--lyrics-highlight-color':colors.highlight.value,'--lyrics-glow-color':colors.glow.value,'--lyrics-font-size':`${(appearance.settings.value.lyricFontSize ?? readSetting('lyricFontSize'))*appearance.settings.value.fontScale}px`,fontFamily:'var(--lyrics-font-family)'}">
  <div class="toolbar"><div><button :aria-pressed="!realtime" @click="realtime=false">{{ settingsText('lyrics.editor.preview.sample') }}</button><button :aria-pressed="realtime" :disabled="!currentLyricsContext?.lines.length" @click="realtime=true">{{ settingsText('lyrics.editor.preview.live') }}</button></div><button :aria-label="paused?settingsText('lyrics.editor.preview.resume'):settingsText('lyrics.editor.preview.pause')" @click="togglePause"><Play v-if="paused" :size="14"/><Pause v-else :size="14"/></button></div>
  <div class="preview-viewport" :style="viewportStyle">
  <ThemeBackground v-if="appearance.settings.value.backgroundMode==='home'" />
  <LyricsHostBackgroundOutlet v-else
    :plugin="appearance.usesPluginBackground.value || rendererDrawsBackground"
    :background="previewBackground"
    :settings="appearance.settings.value"
    :cover-url="displayedCover || ''"
    :paused="paused || (!shared && realtime && currentLyricsContext?.isPlaying === false)"
    :use-styled-background="!shared"
    preview
  />
  <component v-if="renderer?.previewComponent" :is="renderer.previewComponent"
   :key="renderer.id" class="plugin-preview" :read-preview="readPreview" :config="config" />
  <p v-else class="preview-status" role="status">{{ settingsText('lyrics.editor.preview.unavailable') }}</p>
  </div>
 </div>
</template>
<style scoped>
.preview{position:relative;isolation:isolate;overflow:hidden;aspect-ratio:1.85;border-radius:12px;background:var(--smw-bg-panel);border:1px solid var(--smw-border)}.toolbar{position:absolute;inset:12px 12px auto;display:flex;justify-content:flex-end;gap:12px;z-index:1}.toolbar>div{display:flex;gap:2px}.toolbar button{display:grid;place-items:center;border:0;padding:7px 10px;border-radius:7px;background:var(--smw-bg-panel);color:var(--smw-text-secondary);font: var(--smw-font-control);cursor:pointer}.toolbar button[aria-pressed=true]{background:var(--smw-bg-selected);color:var(--smw-text-primary)}.toolbar button:disabled{opacity:.4}.preview-status{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}

.preview-viewport{position:absolute;inset:0 auto auto 0;transform-origin:top left;overflow:hidden}
.plugin-preview{position:absolute;inset:0}
</style>
