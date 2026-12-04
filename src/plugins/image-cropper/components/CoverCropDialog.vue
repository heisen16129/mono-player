<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import { settingsText } from '../../ui-language/settingsText';
import { ImagePlus, Search } from '@lucide/vue';
import { ref, watch } from 'vue';
import { SlotOutlet, useSlotAvailable } from '../../ui-slots/renderer';
import MediaCropDialog from '../../../components/media/MediaCropDialog.vue';
import CoverCropEditor from './CoverCropEditor.vue';

const props = withDefaults(defineProps<{
  searchQuery?: string;
  canSearchImage?: boolean;
  canChooseImage?: boolean;
  imagePath: string;
  saving: boolean;
}>(), {
  canChooseImage: false,
  canSearchImage: true,
});

const emit = defineEmits<{
  chooseImage: [];
  close: [];
  confirm: [payload: { x: number; y: number; size: number; imageDataUrl?: string }];
}>();

const editor = ref<InstanceType<typeof CoverCropEditor> | null>(null);
const isExporting = ref(false);
const searchOpen = ref(false);
const searchAvailable = useSlotAvailable('cover.search');
watch(searchAvailable, available => { if (!available) searchOpen.value = false; });
const searchedImage = ref('');
const exportError = ref('');
watch(() => props.imagePath, () => { searchedImage.value = ''; });

async function confirm() {
  const crop = editor.value?.getCrop();
  if (!crop || isExporting.value) return;
  isExporting.value = true;
  exportError.value = '';
  const imageDataUrl = await editor.value?.exportCropDataUrl();
  if (!imageDataUrl) {
    exportError.value = uiText('封面导出失败，请重新选择图片后再试');
    isExporting.value = false;
    return;
  }
  emit('confirm', { ...crop, imageDataUrl: imageDataUrl ?? undefined });
  isExporting.value = false;
}
</script>

<template>
  <MediaCropDialog :title="uiText('编辑封面')" :z-index="380" :busy="saving || isExporting" @close="emit('close')">
    <CoverCropEditor ref="editor" :image-path="searchedImage || imagePath" :saving="saving" />
    <template #actions>
      <button v-if="canChooseImage && canSearchImage && searchAvailable" type="button" :disabled="saving || isExporting" @click="searchOpen = true"><Search :size="16" aria-hidden="true" />{{ uiText('搜索封面') }}</button>
      <button
        v-if="canChooseImage"
       type="button"
        :disabled="saving"
        @click="emit('chooseImage')"
      >
        <ImagePlus :size="16" aria-hidden="true" />
        {{ uiText('选择图片') }}
      </button>
      <button type="button" :disabled="saving || isExporting" @click="emit('close')">{{ uiText('取消') }}</button>
      <button type="button" :disabled="saving || isExporting || !editor?.ready" @click="editor?.resetPosition()">{{ settingsText('reset') }}</button>
      <button class="primary" type="button" :disabled="saving || isExporting || !editor?.ready" @click="confirm">
        {{ saving || isExporting ? uiText('保存中...') : uiText('保存') }}
      </button>
    </template>
    <template #status><p v-if="exportError" class="cover-crop-error" role="alert">{{ exportError }}</p></template>
  </MediaCropDialog>
  <SlotOutlet name="cover.search" v-if="canSearchImage && searchOpen && searchAvailable" :initial-query="searchQuery || ''" @close="searchOpen = false" @select="searchedImage = $event; searchOpen = false" />
</template>

<style scoped>
.cover-crop-error { font: var(--smw-font-caption); text-align: center; }
</style>
