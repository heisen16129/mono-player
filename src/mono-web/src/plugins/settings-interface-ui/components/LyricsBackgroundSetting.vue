<script setup lang="ts">
import { whenSettingsSaved } from '../../../plugin-host/ui/featureSettings';
import { settingsText } from '../../ui-language/settingsText';
import LyricsBackgroundColorSetting from './LyricsBackgroundColorSetting.vue';
import { useLyricsBackgroundMediaSelection } from '../../lyrics-renderers/composables/useLyricsBackgroundMediaSelection';
import { ChevronDown, RotateCcw } from '@lucide/vue';
import { computed, onBeforeUnmount, ref } from 'vue';
import { DEFAULT_LYRICS_BACKGROUND } from '../../lyrics-renderers/store/defaults';
import { wallpaperProjectSettings } from '../services/wallpaperProjectSettings';
import { type WallpaperEngineProject } from '../types/wallpaperEngine';
import type { LyricsBackgroundSettings } from '../../lyrics-renderers/types/background';
import LyricsBackgroundCropDialog from './LyricsBackgroundCropDialog.vue';
import WallpaperEnginePicker from './WallpaperEnginePicker.vue';
import { wallpaperEngineRuntime, retryWallpaperEngineBackground } from '../../lyrics-page-ui/composables/useWallpaperEngineBackground';
import { useConfiguredBackground } from '../../../composables/useBackgroundResource';

const props = defineProps<{
  coverUrl: string;
  locale: import('../../ui-language/types/locale').Locale;
  preview: (patch: Partial<LyricsBackgroundSettings>) => void;
  value: LyricsBackgroundSettings;
  update: (patch: Partial<LyricsBackgroundSettings>) => void;
}>();

const isOpen = ref(true);
const isCropDialogOpen = ref(false);
const isWallpaperPickerOpen = ref(false);
const mediaName = computed(() => props.value.mediaPath.split(/[\\/]/).pop() || '');
const { selectedPreview, chooseMedia, clearMedia, releasePreview } = useLyricsBackgroundMediaSelection(patch => props.update(patch));
const savedMedia = useConfiguredBackground(
  () => props.value.mediaPath && selectedPreview.value?.path !== props.value.mediaPath ? 'media' : null,
  () => props.value.mediaPath, () => whenSettingsSaved('mono.background-media'), () => props.value.mediaKind !== 'video',
);
const savedWallpaper = useConfiguredBackground(
  () => props.value.wallpaperPreviewPath || props.value.wallpaperProjectType === 'image' && props.value.wallpaperMediaPath ? 'wallpaperPreview' : null,
  () => props.value.wallpaperPreviewPath || props.value.wallpaperMediaPath, () => whenSettingsSaved('mono.background-media'), () => true,
);
const mediaPreviewUrl = computed(() => {
  if (props.value.source === 'cover') return props.coverUrl;
  if (selectedPreview.value?.path === props.value.mediaPath && selectedPreview.value.previewUrl) return selectedPreview.value.previewUrl;
  return props.value.mediaPath ? savedMedia.url.value : props.coverUrl;
});
const previewIsVideo = computed(() => (
  props.value.source !== 'cover'
  && Boolean(props.value.mediaPath)
  && props.value.mediaKind === 'video'
));
const sourceDescription = computed(() => {
  if (props.value.source === 'cover') return settingsText('album.artwork');
  if (props.value.source === 'color') return settingsText('solid.color');
  return mediaName.value || (settingsText('custom.media'));
});
const wallpaperPreviewUrl = savedWallpaper.url;
function failMediaPreview() {
  if (props.value.source === 'cover') return;
  const selected = selectedPreview.value;
  if (selected?.path === props.value.mediaPath) {
    releasePreview();
  } else savedMedia.fail();
}
const wallpaperDescription = computed(() => (
  props.value.wallpaperTitle || (settingsText('choose.from.your.local.library'))
));
const isNativeScene = computed(() => props.value.source === 'wallpaper' && props.value.wallpaperProjectType === 'scene');
const sceneControlHint = computed(() => isNativeScene.value
  ? (settingsText('native.scenes.are.rendered.by.wallpaper.engine')) : undefined);
const wallpaperButtonLabel = computed(() => {
  if (props.value.source !== 'wallpaper') return settingsText('use');
  if (props.value.wallpaperProjectType !== 'scene') return settingsText('active');
  const phase = wallpaperEngineRuntime.value.projectId === props.value.wallpaperProjectId
    ? wallpaperEngineRuntime.value.phase : 'idle';
  if (phase === 'active') return settingsText('active');
  if (phase === 'loading') return settingsText('loading');
  if (phase === 'error') return settingsText('retry');
  return settingsText('selected');
});
function useWallpaper() {
  if (props.value.source === 'wallpaper' && wallpaperEngineRuntime.value.phase === 'error') retryWallpaperEngineBackground();
  else props.update({ source: 'wallpaper' });
}
let previewFrame = 0;
let pendingPreview: Partial<LyricsBackgroundSettings> | null = null;

function flushPreview() {
  if (previewFrame) cancelAnimationFrame(previewFrame);
  previewFrame = 0;
  if (!pendingPreview) return;
  props.preview(pendingPreview);
  pendingPreview = null;
}

function schedulePreview(patch: Partial<LyricsBackgroundSettings>) {
  pendingPreview = { ...pendingPreview, ...patch };
  if (previewFrame) return;
  previewFrame = requestAnimationFrame(flushPreview);
}

onBeforeUnmount(() => {
  if (previewFrame) cancelAnimationFrame(previewFrame);
});

const sliderRows = computed(() => [
  {
    key: 'windowOpacity' as const,
    label: settingsText('window.opacity'),
    min: 0,
    max: 1,
    step: 0.01,
    value: props.value.windowOpacity,
    output: props.value.windowOpacity.toFixed(2),
  },
  {
    key: 'opacity' as const,
    label: settingsText('background.opacity'),
    min: 0,
    max: 1,
    step: 0.01,
    value: props.value.opacity,
    output: props.value.opacity.toFixed(2),
  },
  {
    key: 'blur' as const,
    label: settingsText('background.blur'),
    min: 0,
    max: 60,
    step: 1,
    value: props.value.blur,
    output: String(Math.round(props.value.blur)),
  },
  {
    key: 'positionX' as const,
    label: settingsText('crop.left.right'),
    min: 0,
    max: 100,
    step: 1,
    value: props.value.positionX,
    output: String(Math.round(props.value.positionX)),
  },
  {
    key: 'positionY' as const,
    label: settingsText('crop.top.bottom'),
    min: 0,
    max: 100,
    step: 1,
    value: props.value.positionY,
    output: String(Math.round(props.value.positionY)),
  },
  {
    key: 'scale' as const,
    label: settingsText('crop.scale'),
    min: 1,
    max: 2.8,
    step: 0.01,
    value: props.value.scale,
    output: props.value.scale.toFixed(2),
  },
]);

function selectWallpaper(project: WallpaperEngineProject, manualRoot: string) {
  props.update({
    source: 'wallpaper',
    ...wallpaperProjectSettings(project, manualRoot),
  });
  isWallpaperPickerOpen.value = false;
}

function applyCrop(value: Pick<LyricsBackgroundSettings, 'positionX' | 'positionY' | 'scale'>) {
  props.update(value);
  isCropDialogOpen.value = false;
}

function updateSlider(key: 'windowOpacity' | 'opacity' | 'blur' | 'positionX' | 'positionY' | 'scale', event: Event) {
  schedulePreview({ [key]: Number((event.target as HTMLInputElement).value) });
}

function commitSlider(key: 'windowOpacity' | 'opacity' | 'blur' | 'positionX' | 'positionY' | 'scale', event: Event) {
  flushPreview();
  props.update({ [key]: Number((event.target as HTMLInputElement).value) });
}

function updateColor(patch: Partial<LyricsBackgroundSettings>) {
  flushPreview();
  props.update(patch);
}

function resetSlider(key: 'windowOpacity' | 'opacity' | 'blur' | 'positionX' | 'positionY' | 'scale') {
  props.update({ [key]: DEFAULT_LYRICS_BACKGROUND[key] });
}
</script>

<template>
  <section class="background-panel" :class="{ collapsed: !isOpen }">
    <button class="panel-disclosure" type="button" :aria-expanded="isOpen" @click="isOpen = !isOpen">
      <span class="panel-heading">
        <strong>{{ settingsText('background.media') }}</strong>
        <small>{{ settingsText('color.artwork.images.and.videos') }}</small>
      </span>
      <ChevronDown :size="18" aria-hidden="true" />
    </button>

    <div v-show="isOpen" class="panel-content">
      <div class="source-group">
        <LyricsBackgroundColorSetting :value="value" :cover-url="coverUrl" :locale="locale" @preview="schedulePreview" @update="updateColor" />

        <div class="source-row media-row">
          <span class="media-preview" aria-hidden="true">
            <video v-if="previewIsVideo && mediaPreviewUrl" :src="mediaPreviewUrl" muted playsinline @error="failMediaPreview" />
            <img v-else-if="mediaPreviewUrl" :src="mediaPreviewUrl" alt="" @error="failMediaPreview" />
            <span v-else>{{ value.source === 'cover' ? 'ART' : 'IMG' }}</span>
          </span>
          <span class="source-copy">
            <strong>{{ settingsText('background.media') }}</strong>
            <small :title="value.mediaPath">{{ sourceDescription }}</small>
          </span>
          <span class="media-actions">
            <button class="source-action" :class="{ active: value.source === 'cover' }" type="button" @click="update({ source: 'cover' })">
              {{ settingsText('artwork') }}
            </button>
            <button class="source-action" type="button" @click="chooseMedia">{{ settingsText('choose') }}</button>
            <button class="source-action" type="button" :disabled="isNativeScene" :title="sceneControlHint" @click="isCropDialogOpen = true">{{ settingsText('crop') }}</button>
            <button class="source-action" type="button" :disabled="!value.mediaPath" @click="clearMedia">{{ settingsText('clear') }}</button>
          </span>
        </div>

        <div class="source-row wallpaper-row">
          <span class="wallpaper-mark" aria-hidden="true">
            <img v-if="wallpaperPreviewUrl" :src="wallpaperPreviewUrl" alt="" @error="savedWallpaper.fail" />
            <span v-else>WE</span>
          </span>
          <span class="source-copy">
            <strong>Wallpaper Engine</strong>
            <small :title="value.wallpaperTitle">{{ wallpaperDescription }}</small>
          </span>
          <span class="media-actions">
            <button
              v-if="value.wallpaperProjectId"
              class="source-action"
              :class="{ active: value.source === 'wallpaper' }"
              type="button"
              @click="useWallpaper"
            >
              {{ wallpaperButtonLabel }}
            </button>
            <button class="source-action" type="button" @click="isWallpaperPickerOpen = true">{{ settingsText('library') }}</button>
          </span>
        </div>
      </div>

      <div class="crop-controls">
        <label v-for="row in sliderRows" :key="row.key" class="slider-row" :title="sceneControlHint">
          <span>{{ row.label }}</span>
          <input
            type="range"
            :min="row.min"
            :max="row.max"
            :step="row.step"
            :value="row.value"
            :disabled="isNativeScene"
            @input="updateSlider(row.key, $event)"
            @change="commitSlider(row.key, $event)"
          />
          <output>{{ row.output }}</output>
          <button
            class="reset-button"
            type="button"
            :disabled="isNativeScene"
            :aria-label="`${settingsText('reset')}${row.label}`"
            :title="settingsText('reset')"
            @click.prevent="resetSlider(row.key)"
          >
            <RotateCcw :size="14" aria-hidden="true" />
          </button>
        </label>
      </div>
    </div>
  </section>
  <LyricsBackgroundCropDialog
    v-if="isCropDialogOpen"
    :color="value.color"
    :is-video="previewIsVideo"
    :locale="locale"
    :media-url="mediaPreviewUrl"
    :position-x="value.positionX"
    :position-y="value.positionY"
    :scale="value.scale"
    @close="isCropDialogOpen = false"
    @confirm="applyCrop"
  />
  <WallpaperEnginePicker
    v-if="isWallpaperPickerOpen"
    :locale="locale"
    :manual-root="value.wallpaperRoot"
    :selected-id="value.wallpaperProjectId"
    @close="isWallpaperPickerOpen = false"
    @select="selectWallpaper"
  />
</template>

<style scoped>
.background-panel {
  width: min(100%, 620px);
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: var(--smw-text-body);
  background: color-mix(in srgb, var(--smw-bg-panel) 92%, var(--smw-bg-input));
}

.panel-disclosure {
  display: flex;
  width: 100%;
  min-height: 52px;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
}

.panel-disclosure:hover {
  background: var(--smw-bg-hover);
}

.panel-disclosure svg {
  flex: none;
  color: var(--smw-icon-muted);
  transition: transform 160ms ease;
}

.background-panel.collapsed .panel-disclosure svg {
  transform: rotate(-90deg);
}

.panel-heading,
.source-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
  text-align: left;
}

.panel-heading strong,
.source-copy strong {
  overflow: hidden;
  font: var(--smw-font-section-title);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-heading small,
.source-copy small {
  overflow: hidden;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-content {
  display: grid;
  gap: 8px;
  padding: 0 9px 9px;
}

.source-group {
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: var(--smw-bg-canvas);
}

.source-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  gap: 9px;
  min-height: 56px;
  align-items: center;
  padding: 7px 8px;
}

.source-group > * + .source-row {
  border-top: 1px solid var(--smw-border);
}

.media-preview,
.wallpaper-mark {
  position: relative;
  display: grid;
  width: 42px;
  height: 34px;
  flex: none;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: 7px;
  background: var(--smw-bg-input);
}

.media-preview img,
.media-preview video,
.wallpaper-mark img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.media-preview > span,
.wallpaper-mark {
  color: var(--smw-text-secondary);
  font-size: 10px;
  font-weight: 760;
}

.wallpaper-mark {
  color: var(--smw-text-body);
  background: var(--smw-bg-selected);
}

.media-actions {
  display: flex;
  gap: 5px;
  align-items: center;
}

.source-action,
.reset-button {
  display: inline-grid;
  min-height: 28px;
  place-items: center;
  border: 1px solid var(--smw-border);
  border-radius: 7px;
  color: var(--smw-text-body);
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
  cursor: pointer;
}

.source-action {
  padding: 0 10px;
}

.source-action:hover:not(:disabled),
.reset-button:hover:not(:disabled) {
  border-color: var(--smw-border-strong);
  background: var(--smw-bg-hover);
}

.source-action.active {
  border-color: var(--smw-border-strong);
  color: var(--smw-text-primary);
  background: var(--smw-bg-selected);
}

.source-action:focus-visible,
.reset-button:focus-visible,
.panel-disclosure:focus-visible,
.slider-row input:focus-visible {
  outline: 2px solid var(--smw-button-primary);
  outline-offset: 2px;
}

.source-action:disabled,
.reset-button:disabled,
.slider-row input:disabled {
  cursor: default;
  opacity: 0.45;
}

.crop-controls {
  display: grid;
  gap: 6px;
}

.slider-row {
  display: grid;
  grid-template-columns: minmax(92px, 128px) minmax(120px, 1fr) 44px 28px;
  gap: 9px;
  min-height: 42px;
  align-items: center;
  padding: 6px 7px 6px 10px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  background: var(--smw-bg-canvas);
  font: var(--smw-font-body);
}

.slider-row > span {
  font-weight: var(--smw-font-weight-medium);
}

.slider-row input {
  width: 100%;
  min-width: 0;
  margin: 0;
  accent-color: var(--smw-button-primary);
  cursor: pointer;
}

.slider-row output {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.reset-button {
  width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 0;
  color: var(--smw-icon-muted);
}

@media (max-width: 760px) {
  .source-row {
    grid-template-columns: 44px minmax(0, 1fr);
  }

  .source-row > .source-action,
  .media-actions,
    .media-actions {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

    .slider-row {
    grid-template-columns: minmax(88px, 1fr) 44px 28px;
}

  .slider-row input {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
