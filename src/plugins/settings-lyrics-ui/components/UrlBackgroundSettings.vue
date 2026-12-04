<script setup lang="ts">
import { SlotOutlet } from '../../ui-slots/renderer';
import { lyricsBackgroundSectionSlots as slots } from '../registerStyleTab';
import { ref } from 'vue';
import { Plus,Pencil,Trash2 } from '@lucide/vue';
import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
import { normalizeUrl } from '../../lyrics-renderers/backgrounds/settings';
import type { LyricsAppearancePatch } from '../../lyrics-renderers/appearance';
const props=defineProps<{save:(patch:LyricsAppearancePatch)=>Promise<boolean>}>();
const {settings}=useLyricsAppearance();const editing=ref<string|null>(null),url=ref(''),note=ref(''),error=ref('');
const saving = ref(false);
function start(id=''){editing.value=id;const item=settings.value.backgrounds.urls.find(i=>i.id===id);url.value=item?.url??'';note.value=item?.note??'';error.value='';}
async function commit() {
 if (saving.value) return;
 const normalized = normalizeUrl(url.value);
 if (!normalized || normalized.length > 2048) {
  error.value = '请输入有效且不超过 2048 字符的 http 或 https 网址。';
  return;
 }
 const id = editing.value || crypto.randomUUID();
 const urls = settings.value.backgrounds.urls.filter(item => item.id !== id);
 urls.push({ id, url: normalized, note: note.value.trim() });
 error.value = '';
 saving.value = true;
 try {
  if (await props.save({ backgrounds: { urls, selectedUrl: id } })) editing.value = null;
 } finally {
  saving.value = false;
 }
}
function remove(id:string){props.save({backgrounds:{urls:settings.value.backgrounds.urls.filter(i=>i.id!==id),selectedUrl:settings.value.backgrounds.selectedUrl===id?null:settings.value.backgrounds.selectedUrl}});}
</script>
<template>
 <details class="lyrics-settings-card" open>
  <summary>网页背景</summary><div class="setting-group">
   <div v-for="item in settings.backgrounds.urls" :key="item.id" class="web-row"><button class="choose" :disabled="saving" :aria-pressed="settings.backgrounds.selectedUrl===item.id" @click="save({backgrounds:{selectedUrl:item.id}})">{{item.note||item.url}}<small v-if="item.note">{{item.url}}</small></button><button :disabled="saving" :aria-label="'编辑 '+(item.note||item.url)" @click="start(item.id)"><Pencil :size="13"/></button><button :disabled="saving" :aria-label="'删除 '+(item.note||item.url)" @click="remove(item.id)"><Trash2 :size="13"/></button></div>
   <button v-if="settings.backgrounds.urls.length<20" class="add" :disabled="saving" @click="start()"><Plus :size="14"/>添加网页</button>
   <SlotOutlet :name="slots.web + '.rows'" :slot-props="{ mode: settings.backgroundMode }" />
  </div>
  <form v-if="editing!==null" class="setting-group" @submit.prevent="commit"><label class="setting-row"><span>名称</span><input v-model="note" maxlength="120" placeholder="背景名称" :disabled="saving"></label><label class="setting-row"><span>网址</span><input v-model="url" maxlength="2048" placeholder="https://example.com" required :disabled="saving"></label><div class="buttons"><button type="button" :disabled="saving" @click="editing=null">取消</button><button type="submit" :disabled="saving">{{ saving ? '保存中…' : '保存并使用' }}</button></div></form>
  <p v-if="error" class="notice" role="alert">{{error}}</p>
  <p class="notice">网页在隔离框架中运行。部分网站禁止嵌入，出现空白时请换用支持嵌入的页面；预览缩略图不会提前加载网页。</p>
 <SlotOutlet :name="slots.web" :slot-props="{ mode: settings.backgroundMode }" />
 </details>
</template>
<style scoped>
@import './lyricsSharedSettings.css';
.web-row{display:flex;align-items:center;gap:6px;padding:10px}.web-row+.web-row{border-top:1px solid var(--smw-border)}button{border:0;background:none;color:var(--smw-text-secondary);font: var(--smw-font-control);cursor:pointer;padding:6px}.choose{text-align:left;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}.choose small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.choose[aria-pressed=true]{color:var(--smw-button-primary)}.add{display:flex;gap:8px;align-items:center;padding:16px}.buttons{display:flex;gap:8px;justify-content:flex-end;padding:12px}.buttons button{border:1px solid var(--smw-border);border-radius:7px;padding:6px 10px}
</style>
