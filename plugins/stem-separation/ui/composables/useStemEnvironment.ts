import { separation } from '../api';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { StemEnvironmentStatus } from '../types/stemSeparation';
import { getErrorMessage } from '../utils/error';

export function useStemEnvironment() {
  const environment = ref<StemEnvironmentStatus>({ stage: 'checking', message: '正在读取分离环境状态…', pythonPath: null });
  const busy = computed(() => ['checking', 'installing', 'cancelling'].includes(environment.value.stage));
  const ready = computed(() => environment.value.stage === 'ready');
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function fail(cause: unknown) { environment.value = { stage: 'error', message: getErrorMessage(cause), pythonPath: null }; }
  async function refresh() {
    try { const next = await separation.getEnvironment(); if (!disposed) environment.value = next; }
    catch (cause) { fail(cause); }
    finally { if (!disposed && busy.value) timer = setTimeout(refresh, 1000); }
  }
  async function prepare() {
    try {
      environment.value = await separation.prepareEnvironment();
      if (!disposed && busy.value) { clearTimeout(timer); timer = setTimeout(refresh, 1000); }
    }
    catch (cause) { fail(cause); }
  }
  async function cancel() {
    try { await separation.cancelEnvironment(); }
    catch (cause) { fail(cause); }
  }
  onMounted(async () => {
    try {
      const current = await separation.getEnvironment();
      if (disposed) return;
      const next = current.stage === 'idle' ? await separation.checkEnvironment() : current;
      if (disposed) return;
      environment.value = next;
      if (busy.value) timer = setTimeout(refresh, 1000);
    }
    catch (cause) { fail(cause); }
  });
  onBeforeUnmount(() => { disposed = true; clearTimeout(timer); });
  return { environment, busy, ready, prepare, cancel };
}
