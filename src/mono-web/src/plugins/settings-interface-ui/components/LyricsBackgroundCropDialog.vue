<script setup lang="ts">
import MediaCropDialog from '../../../components/media/MediaCropDialog.vue';
import MediaCropStage from '../../../components/media/MediaCropStage.vue';
import { settingsText } from '../../ui-language/settingsText';
import { computed, reactive, ref } from 'vue';

const props = defineProps<{
  color: string;
  isVideo: boolean;
  locale: import('../../ui-language/types/locale').Locale;
  mediaUrl: string;
  positionX: number;
  positionY: number;
  scale: number;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [value: { positionX: number; positionY: number; scale: number }];
}>();

const isDragging = ref(false);
const draft = reactive({
  positionX: props.positionX,
  positionY: props.positionY,
  scale: props.scale,
});
let dragState: { pointerId: number; x: number; y: number } | null = null;

const mediaStyle = computed(() => ({
  objectPosition: `${draft.positionX}% ${draft.positionY}%`,
  transform: `scale(${draft.scale * 1.002})`,
  transformOrigin: `${draft.positionX}% ${draft.positionY}%`,
}));

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  dragState = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  isDragging.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function moveDrag(event: PointerEvent) {
  if (!dragState || dragState.pointerId !== event.pointerId) return;
  event.preventDefault();
  const stage = event.currentTarget as HTMLElement;
  const rect = stage.getBoundingClientRect();
  const deltaX = event.clientX - dragState.x;
  const deltaY = event.clientY - dragState.y;
  dragState.x = event.clientX;
  dragState.y = event.clientY;
  draft.positionX = clamp(draft.positionX - (deltaX / Math.max(1, rect.width)) * 100 / draft.scale, 0, 100);
  draft.positionY = clamp(draft.positionY - (deltaY / Math.max(1, rect.height)) * 100 / draft.scale, 0, 100);
}

function stopDrag(event: PointerEvent) {
  if (!dragState || dragState.pointerId !== event.pointerId) return;
  const stage = event.currentTarget as HTMLElement;
  if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  dragState = null;
  isDragging.value = false;
}

function adjustScale(event: WheelEvent) {
  event.preventDefault();
  draft.scale = clamp(draft.scale + (event.deltaY < 0 ? 0.08 : -0.08), 1, 2.8);
}

function resetCrop() {
  draft.positionX = 50;
  draft.positionY = 50;
  draft.scale = 1;
}
</script>

<template>
  <MediaCropDialog :title="settingsText('crop.background.media')" :z-index="180" @close="emit('close')">
    <MediaCropStage
      :class="{ dragging: isDragging }"
      :style="{ backgroundColor: color }"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @pointerup="stopDrag"
      @pointercancel="stopDrag"
      @wheel="adjustScale"
    >
      <video class="crop-video"
        v-if="isVideo && mediaUrl"
        :src="mediaUrl"
        :style="mediaStyle"
        autoplay
        loop
        muted
        playsinline
      />
      <img class="crop-media" v-else-if="mediaUrl" :src="mediaUrl" :style="mediaStyle" alt="" />
      <span class="crop-empty" v-else>{{ settingsText('no.preview.available') }}</span>
    </MediaCropStage>
    <template #actions>
      <button type="button" @click="emit('close')">{{ settingsText('cancel') }}</button>
      <button type="button" @click="resetCrop">{{ settingsText('reset') }}</button>
      <button class="primary" type="button" @click="emit('confirm', { ...draft })">
        {{ settingsText('use.crop') }}
      </button>
    </template>
  </MediaCropDialog>
</template>

<style scoped>
.crop-media,
.crop-video {
  position: absolute;
  inset: -1px;
  width: calc(100% + 2px);
  height: calc(100% + 2px);
  object-fit: cover;
  user-select: none;
  pointer-events: none;
  will-change: transform, object-position;
}

.crop-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

</style>
