<script setup lang="ts">
import { usePluginContext } from '../../remote-client/vue';
const ctx = usePluginContext();
import { computed, onMounted, ref } from 'vue';
import { Search } from '@lucide/vue';
import { listSystemFontFamilies } from '../services/systemFonts';
import { useBaseDialog } from '../../base-dialog/vue';
import { fontFamily } from '../../lyrics-renderers/appearance';

defineProps<{ selected: string }>();
const emit = defineEmits<{ close: []; select: [family: string] }>();
const BaseDialog = useBaseDialog();
const query = ref('');
const searchInput = ref<HTMLInputElement>();
const families = ref<string[]>([]);
const status = ref<'loading' | 'ready' | 'unavailable'>('loading');
const matches = computed(() => {
 const term = query.value.trim().toLocaleLowerCase();
 return families.value.filter(family => family.toLocaleLowerCase().includes(term));
});

onMounted(async () => {
 searchInput.value?.focus({ preventScroll: true });
 try {
  families.value = (await listSystemFontFamilies(ctx)).sort((a, b) => a.localeCompare(b));
  status.value = families.value.length ? 'ready' : 'unavailable';
 } catch {
  status.value = 'unavailable';
 }
});
</script>

<template>
 <Teleport to="body">
  <BaseDialog class="use-app-theme settings-typography" title="选择自定义字体" label="选择自定义字体" close-label="关闭字体选择"
   width="min(562px, calc(100vw - 32px))" max-height="min(640px, calc(100vh - 40px))"
   grid-template-rows="auto minmax(0, 1fr)" overflow="hidden" :z-index="185" close-on-overlay
   @close="emit('close')">
   <div class="font-picker" @keydown.esc.stop="emit('close')">
    <p class="hint">从系统已安装的字体中选择。</p>
    <label class="search"><Search :size="15" aria-hidden="true" /><input ref="searchInput" v-model="query" type="search" placeholder="搜索字体" aria-label="搜索字体"></label>
    <div class="current"><small>当前自定义字体</small><strong>{{ selected || '未启用' }}</strong></div>
    <p v-if="status === 'loading'" class="hint" role="status">正在读取系统字体…</p>
    <form v-else-if="status === 'unavailable'" @submit.prevent="query.trim() && emit('select', query.trim())">
     <p class="hint" role="status">无法读取系统字体列表，可以输入已安装字体的名称。</p>
     <button type="submit" :disabled="!query.trim()">使用此字体</button>
    </form>
    <p v-else-if="!matches.length" class="hint" role="status">没有找到匹配的字体。</p>
    <div v-else class="font-results" aria-label="系统字体">
     <button v-for="family in matches" :key="family" type="button" :aria-pressed="selected === family" @click="emit('select', family)">
      <strong :style="{ fontFamily: fontFamily('custom', family) }">{{ family }}</strong>
      <small>{{ family }}</small>
     </button>
    </div>
   </div>
  </BaseDialog>
 </Teleport>
</template>

<style scoped>
.font-picker { display: flex; flex-direction: column; gap: 12px; min-height: 0; padding: 14px 20px 20px; overflow: auto; }
.hint, small { margin: 0; font: var(--smw-font-caption); color: var(--smw-text-secondary); }
.search { display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--smw-border); border-radius: 8px; background: var(--smw-bg-input); color: var(--smw-text-secondary); }
.search:focus-within { border-color: var(--smw-button-primary); }
.search input { flex: 1; min-width: 0; padding: 8px 0; border: 0; outline: 0; background: transparent; color: var(--smw-text-primary); font: inherit; }
.current { display: grid; gap: 4px; padding: 10px 12px; border-radius: 8px; background: var(--smw-bg-panel); font: var(--smw-font-body); }
.current strong { font: var(--smw-font-nav); }
.font-results { min-height: 0; max-height: 360px; overflow: auto; }
button { border: 1px solid var(--smw-border); border-radius: 8px; padding: 8px 12px; background: var(--smw-bg-input); color: var(--smw-text-primary); font: var(--smw-font-body); cursor: pointer; }
.font-results button { display: grid; gap: 4px; width: 100%; border-color: transparent; background: transparent; text-align: left; }
.font-results button:hover, .font-results button[aria-pressed=true] { background: var(--smw-bg-selected); }
button:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }
form button { margin-top: 8px; font: var(--smw-font-dialog-action); }
</style>
