<script setup lang="ts">
import { nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { hostClient } from '../../../platform/host';
import { pluginPageHost } from '../../pages/host';
import { createPageSession, type PageActivation } from '../../pages/session';
import { connectPackagePage } from '../../transport/packageConnection';
import { startupState } from '../state';

const props = defineProps<{ shellReady: boolean }>();
const emit = defineEmits<{ finished: [cleanup: Promise<void>] }>();
const LOOKUP_GRACE_MS = 1200;
const FRAME_GRACE_MS = 3000;
const MIN_VISIBLE_MS = 900;
const EXIT_GRACE_MS = 1500;
const activation = shallowRef<PageActivation>();
const frame = ref<HTMLIFrameElement>();
const visible = ref(false);
const interactive = ref(false);
const revealing = ref(false);
const session = createPageSession('', { ...pluginPageHost, start: () => hostClient.startStartupPage() });
let disconnect: (() => void) | undefined;
let closed = false;
let firstVisibleAt: number | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let exitTimer: ReturnType<typeof setTimeout> | undefined;

function close() {
  if (closed) return session.close();
  closed = true;
  clearTimeout(timer);
  clearTimeout(exitTimer);
  revealing.value = false;
  visible.value = false;
  activation.value = undefined;
  disconnect?.();
  disconnect = undefined;
  return session.close();
}

function finish() {
  if (closed) return;
  emit('finished', close());
}

function scheduleFinish() {
  if (closed) return;
  if (!props.shellReady) { revealing.value = false; return; }
  clearTimeout(timer);
  if (interactive.value) return;
  const delay = firstVisibleAt === undefined
    ? (activation.value ? FRAME_GRACE_MS : LOOKUP_GRACE_MS)
    : Math.max(0, MIN_VISIBLE_MS - (performance.now() - firstVisibleAt));
  timer = setTimeout(() => {
    if (firstVisibleAt === undefined) {
      console.warn(activation.value
        ? 'Startup plugin page did not respond to the host'
        : 'Startup plugin lookup timed out');
    }
    finish();
  }, delay);
}

function handleStartupKey(event: KeyboardEvent, confirm: () => void) {
  if (!interactive.value || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    finish();
    return;
  }
  if (event.key !== 'Enter' || (event.target instanceof Element && event.target.closest('button'))) return;
  event.preventDefault();
  if (!event.repeat) confirm();
}

watch(() => props.shellReady, scheduleFinish, { immediate: true });

onMounted(async () => {
  try {
    const current = await session.start();
    if (closed) return;
    activation.value = current;
    scheduleFinish();
  } catch (error) {
    if (closed) return;
    if ((error as { code?: string } | null)?.code !== 'NOT_FOUND') {
      console.warn('Startup plugin activation failed', error);
    }
    finish();
  }
});

function frameFailed(error: unknown) {
  if (closed) return;
  console.warn('Startup plugin frame failed', error);
  finish();
}

async function loaded() {
  if (!frame.value || !activation.value || !session.isCurrent() || disconnect) return;
  try {
    disconnect = connectPackagePage(frame.value, activation.value.frameUrl, {
      ...session,
      watchStartupConfirm(confirm) {
        const listener = (event: KeyboardEvent) => handleStartupKey(event, confirm);
        window.addEventListener('keydown', listener, true);
        return () => window.removeEventListener('keydown', listener, true);
      },
      async dispatch(request) {
        if (request.method === 'startup.snapshot') {
          const { stage, ready } = startupState.getSnapshot();
          const params = request.params as { interactive?: unknown; exit?: unknown } | null;
          if (params?.exit === true) {
            // Opt-in only: legacy startup pages keep the opaque backing.
            if (!closed && visible.value && interactive.value && props.shellReady
                && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
              revealing.value = true;
              exitTimer ??= setTimeout(finish, EXIT_GRACE_MS);
              await nextTick();
            }
            return { stage, ready, interactive: interactive.value, reveal: revealing.value };
          }
          if (!visible.value) {
            interactive.value = params?.interactive === true;
            visible.value = true;
            firstVisibleAt = performance.now();
            scheduleFinish();
          }
          // Only the bundled page receives the host's appearance token.
          const appearance = activation.value?.pluginId === 'mono.startup-ui'
            ? { primary: getComputedStyle(document.documentElement).getPropertyValue('--smw-button-primary').trim() }
            : undefined;
          return { stage, ready, interactive: interactive.value, ...(appearance && { appearance }) };
        }
        if (request.method === 'startup.complete' && interactive.value) {
          if (revealing.value) { finish(); return null; }
          clearTimeout(exitTimer);
          interactive.value = false;
          scheduleFinish();
          return null;
        }
        return session.dispatch(request);
      },
    }, () => frameFailed('Plugin page connection closed'));
    await session.ready();
  } catch (error) {
    frameFailed(error);
  }
}

onScopeDispose(() => {
  if (!closed) void close().catch(error => console.warn('Startup page cleanup failed', error));
});
</script>

<template>
  <iframe
    v-if="activation"
    ref="frame"
    class="startup-package"
    :class="{ visible, interactive, revealing }"
    :src="activation.frameUrl"
    :title="activation.title"
    :tabindex="interactive ? 0 : -1"
    :aria-hidden="!visible"
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    @load="loaded"
    @error="frameFailed('Plugin iframe failed to load')"
  />
</template>

<style scoped>
.startup-package {
  position: absolute;
  inset: 0;
  z-index: 3;
  width: 100%;
  height: 100%;
  border: 0;
  opacity: 0;
  pointer-events: none;
}
.startup-package.visible { opacity: 1; }
.startup-package.interactive { pointer-events: auto; }
</style>
