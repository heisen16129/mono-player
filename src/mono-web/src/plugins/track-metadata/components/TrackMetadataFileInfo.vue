<script setup lang="ts">
import { uiText } from '../../ui-language/uiText';
import TrackMetadataInfoRow from './TrackMetadataInfoRow.vue';

withDefaults(defineProps<{
  addedAtLabel: string;
  bitrateLabel: string;
  bitDepthLabel: string;
  channelsLabel: string;
  codecLabel: string;
  containerFormatLabel: string;
  durationLabel: string;
  fileName: string;
  filePathLabel: string;
  fileSizeLabel: string;
  losslessLabel: string;
  sampleRateLabel: string;
  variant?: 'details' | 'properties';
}>(), {
  variant: 'properties',
});
</script>

<template>
  <section class="metadata-file-info">
    <h3>{{ variant === 'details' ? uiText('文件信息') : uiText('文件属性') }}</h3>
    <dl :class="{ 'property-grid': variant === 'properties' }">
      <template v-if="variant === 'details'">
      <TrackMetadataInfoRow :label="uiText('时长')" :value="durationLabel" />
      <TrackMetadataInfoRow :label="uiText('文件大小')" :value="fileSizeLabel" />
      <TrackMetadataInfoRow :label="uiText('编码')" :value="codecLabel" />
      <TrackMetadataInfoRow :label="uiText('文件名')" :value="fileName" :title="fileName" />
      <TrackMetadataInfoRow :label="uiText('文件位置')" :value="filePathLabel" :title="filePathLabel" />
      <TrackMetadataInfoRow :label="uiText('添加日期')" :value="addedAtLabel" />
      </template>
      <template v-else>
        <TrackMetadataInfoRow :label="uiText('容器格式')" :value="containerFormatLabel" />
        <TrackMetadataInfoRow :label="uiText('码率')" :value="bitrateLabel" />
        <TrackMetadataInfoRow :label="uiText('采样率')" :value="sampleRateLabel" />
        <TrackMetadataInfoRow :label="uiText('位深')" :value="bitDepthLabel" />
        <TrackMetadataInfoRow :label="uiText('无损')" :value="losslessLabel" />
        <TrackMetadataInfoRow :label="uiText('声道数')" :value="channelsLabel" />
      </template>
    </dl>
  </section>
</template>

<style scoped>
.metadata-file-info {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--smw-border-soft);
  border-radius: 8px;
  background: var(--smw-bg-workspace);
}

.metadata-file-info h3 {
  margin: 0;
  color: var(--smw-text-primary);
  font: var(--smw-font-section-title);
}

.metadata-file-info dl {
  display: grid;
  gap: 8px;
  margin: 0;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}

.metadata-file-info dl.property-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.metadata-file-info dl.property-grid :deep(.metadata-info-row) {
  display: grid;
  grid-template-columns: 1fr;
  gap: 2px;
  min-width: 0;
  padding: 6px 9px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--smw-bg-input) 82%, transparent);
}

@media (max-width: 920px) {
  .metadata-file-info dl.property-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .metadata-file-info dl.property-grid {
    grid-template-columns: 1fr;
  }
}

</style>
