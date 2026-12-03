<script setup lang="ts">
import { usePlayerStore } from '../../stores/player';
import { usePluginContext } from '../remote-client/vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import type {} from './index';
import type { Locale } from './types/locale';
import LanguageSelect from './LanguageSelect.vue';
const player=usePlayerStore();
const ctx=usePluginContext();
const {notify}=useNotifications();
function select(locale:Locale){
  const language=ctx.get('mono.ui-language');
  if(!language)return;
  void language.select(locale).catch(error=>notify(error instanceof Error?error.message:String(error),'error'));
}
</script>
<template>
  <LanguageSelect :locale="player.settings.locale" @set-locale="select" />
</template>
