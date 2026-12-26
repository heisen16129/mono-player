<script setup lang="ts">
import { useId } from 'vue';
import { readSetting, saveSetting } from '../../../plugin-host/ui/featureSettings';
import { t } from '../../ui-language/i18n';

const options = [5, 10, 15, 20, 25];
const group = useId();
</script>

<template>
  <details class="general-card" open>
    <summary :id="group">{{ t(readSetting('locale'), 'maxHistory') }}</summary>
    <div class="general-card-body">
      <div class="general-segments" role="group" :aria-labelledby="group">
        <label v-for="option in options" :key="option" class="general-segment">
          <input type="radio" :name="group" :value="option" :checked="readSetting('searchHistoryLimit') === option"
            @change="saveSetting('searchHistoryLimit', option)">{{ option }}
        </label>
      </div>
    </div>
  </details>
</template>
