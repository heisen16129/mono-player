<script setup lang="ts">
import { readSetting, saveSetting } from '../../plugin-host/ui/featureSettings';
import { settingsText } from '../ui-language/settingsText';

</script>
<template>
  <label class="option-row">
    <input type="checkbox" role="switch" :checked="readSetting('showTrackCovers')" @change="saveSetting('showTrackCovers', ($event.target as HTMLInputElement).checked)" />
    {{ settingsText('show.artwork') }}
  </label>
</template>
