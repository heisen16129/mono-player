<script setup lang="ts">
import { uiText } from '../../../ui-language/uiText';
import { computed } from 'vue';
import { t } from '../../../ui-language/i18n';
import type { Locale } from '../../../ui-language/types/locale';
import { useBaseDialog } from '../../../base-dialog/vue';
const BaseDialog = useBaseDialog();
import PlaylistCoverPicker from './PlaylistCoverPicker.vue';
import PlaylistNameField from './PlaylistNameField.vue';

const props = defineProps<{
  cover: string | null;
  editing: boolean;
  locale: Locale;
  name: string;
}>();

const emit = defineEmits<{
  'update:name': [value: string];
  chooseCover: [];
  clearCover: [];
  close: [];
  confirm: [];
}>();

const chooseCoverLabel = computed(() => uiText('选择封面'));
const clearCoverLabel = computed(() => uiText('清除封面'));
const title = computed(() => props.editing ? uiText('重命名歌单') : uiText('创建歌单'));
</script>

<template>
  <BaseDialog :label="title" :close-label="t(locale, 'close')" :title="title" width="min(420px, calc(100vw - 32px))" @close="$emit('close')">

      <form class="playlist-dialog-form" @submit.prevent="$emit('confirm')">
        <div class="playlist-dialog-body">
          <PlaylistCoverPicker
            v-if="!editing"
            :choose-label="chooseCoverLabel"
            :clear-label="clearCoverLabel"
            :cover="cover"
            @choose="emit('chooseCover')"
            @clear="emit('clearCover')"
          />
          <PlaylistNameField
            :label="uiText('歌单名称')"
            :name="name"
            :placeholder="uiText('新建歌单')"
            @update:name="emit('update:name', $event)"
          />
        </div>

        <footer class="scan-dialog-actions">
          <button class="secondary-button" type="button" @click="$emit('close')">
            {{ t(locale, 'close') }}
          </button>
          <button class="confirm-button" type="submit" :disabled="!name.trim()">
            {{ t(locale, 'confirm') }}
          </button>
        </footer>
      </form>
  </BaseDialog>
</template>

<style scoped>
.playlist-dialog-body {
  display: grid;
  gap: 18px;
  padding: 16px 18px 20px;
}

.scan-dialog-actions {
  --button-min-height: 32px;
  --button-padding-x: 16px;
  --button-min-width: 58px;

  display: flex;
  gap: 8px;
  justify-content: flex-end;
  padding: 14px 18px 16px;
  border-top: 1px solid var(--smw-border-soft);
}

</style>
