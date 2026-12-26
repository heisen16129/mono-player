<script setup lang="ts">
import { onMounted } from 'vue';
import { loadSettingsGroups, readSetting, saveSetting } from '../../../../plugin-host/ui/featureSettings';
import { settingsText } from '../../../ui-language/settingsText';
import { useFileSelection } from '../../../storage-files/vue';
import { useNotifications } from '../../../notifications/composables/useNotifications';
import { getErrorMessage } from '../../../../utils/error';
import { displayPath } from '../../../../utils/path';
const { selectFolders } = useFileSelection();
const { notify } = useNotifications();

onMounted(() => {
  void loadSettingsGroups(['mono.download-service']).catch(error => notify(getErrorMessage(error), 'error'));
});

function setDownloadDir(value: string) {
  saveSetting('downloadDir', value);
}

async function chooseDownloadDir() {
  try {
    const selected = (await selectFolders({
      multiple: false,
      title: settingsText('choose.download.directory'),
    }))?.[0];

    if (typeof selected === 'string') {
      setDownloadDir(selected);
    }
  } catch (error) {
    notify(getErrorMessage(error), 'error');
  }
}
</script>

<template>
  <label class="field-row wide-field">
    <span>{{ settingsText('download.location') }}</span>
    <span class="path-field">
      <input
        type="text"
        :value="displayPath(readSetting('downloadDir'))"
        :placeholder="settingsText('choose.music.download.directory')"
        @change="setDownloadDir(($event.target as HTMLInputElement).value)"
      />
      <button class="secondary-button compact" type="button" @click="chooseDownloadDir">
        {{ settingsText('choose') }}
      </button>
    </span>
  </label>
</template>

<style scoped>
.field-row {
  display: grid;
  gap: 8px;
  max-width: 280px;
}

.wide-field {
  max-width: 560px;
}

.field-row span {
  margin: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-body);
}

.field-row > span:first-child {
  font: var(--smw-font-section-title);
}

.path-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  grid-auto-columns: max-content;
  gap: 8px;
  align-items: center;
}

.path-field input {
  height: 36px;
  min-width: 0;
  padding: 0 12px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: var(--smw-text-body);
  background: var(--smw-bg-input);
  font: inherit;
  outline: none;
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
}

.path-field input:hover {
  border-color: var(--smw-text-muted);
}

.path-field input:focus {
  border-color: var(--smw-button-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--smw-button-primary) 14%, transparent);
}

.secondary-button.compact:hover {
  border-color: color-mix(in srgb, var(--smw-button-primary) 34%, var(--smw-border));
  color: var(--smw-button-primary);
  background: color-mix(in srgb, var(--smw-button-primary) 8%, var(--smw-bg-input));
}

.secondary-button.compact:focus-visible {
  border-color: var(--smw-button-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--smw-button-primary) 14%, transparent);
  outline: none;
}
</style>
