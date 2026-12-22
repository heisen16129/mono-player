<script setup lang="ts">
import { computed, onErrorCaptured, onMounted, onScopeDispose, ref, watch } from 'vue';
import type { StartupViews } from '../views';

const props = withDefaults(defineProps<{ shellReady: boolean; playPackage: boolean; views?: StartupViews; canLoadClient?: boolean }>(), { canLoadClient: true });
const emit = defineEmits<{ presentationFinished: [cleanup: Promise<void>] }>();
const builtin = 'mono.startup-ui';
const selected = ref<string>();
const revealing = ref(false);
const view = computed(() => props.views?.get(selected.value ?? ''));
let finished = false;
let deadline: ReturnType<typeof setTimeout> | undefined;
function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(deadline);
  emit('presentationFinished', Promise.resolve());
}
function reveal() {
  if (!finished && props.shellReady) revealing.value = true;
}
watch(() => props.views, async (views, _old, cleanup) => {
  if (!views || finished) return;
  let live = true;
  cleanup(() => { live = false; });
  try {
    const { selectedId, styles } = await views.selection();
    if (!live || finished) return;
    const item = styles.find(style => style.id === selectedId);
    if (item?.client && !item.builtin) {
      if (!props.canLoadClient) {
        if (views.get(builtin)) selected.value = builtin;
        else finish();
      } else {
        selected.value = item.id;
        if (!view.value) scheduleFallback(4500);
      }
    } else selected.value = builtin;
  } catch {
    if (live && !finished) selected.value = builtin;
  }
}, { immediate: true });
watch(view, (next, previous) => {
  if (next) clearTimeout(deadline);
  else if (previous) finish();
});
function scheduleFallback(delay: number) {
  clearTimeout(deadline);
  deadline = setTimeout(() => {
    if (!view.value && !finished) {
      // Missing optional animations must not prevent the shell from opening.
      if (props.views?.get(builtin) && selected.value !== builtin) selected.value = builtin;
      else finish();
    }
  }, delay);
}
onMounted(() => { if (!view.value && !deadline) scheduleFallback(1300); });
onScopeDispose(() => clearTimeout(deadline));
onErrorCaptured(error => {
  console.warn('Client startup view failed', error);
  finish();
  return false;
});
</script>

<template>
  <div class="startup-host-overlay" :class="{ revealing }">
    <component v-if="playPackage && view" :is="view.component" :key="view.id"
      :shell-ready="shellReady" :finish="finish" :reveal="reveal" />
    <div v-else class="startup-placeholder" aria-hidden="true">M</div>
  </div>
</template>

<style scoped>
.startup-host-overlay {position:fixed;inset:0;z-index:9999;background:var(--smw-bg-canvas);display:grid;place-items:center}
.startup-host-overlay.revealing {background:transparent}
.startup-placeholder {display:grid;place-items:center;width:48px;height:48px;border-radius:50%;background:var(--smw-button-primary,#4388dd);color:white;font:700 26px/1 system-ui,sans-serif}
</style>
