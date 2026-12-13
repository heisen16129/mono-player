<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { usePluginContext } from '../remote-client/vue';
import { translationLocale } from '../ui-language/translations';
import { connectRuntimeLog, type LogEntry } from './session';
import { setFrontendRecording } from './frontendCapture';

const ctx = usePluginContext();
const tr = (zh: string, en: string) => translationLocale.value.startsWith('zh') ? zh : en;
const entries = shallowRef<LogEntry[]>([]);
const recording = ref(true);
const loading = ref(true);
const changing = ref(false);
const writing = ref(false);
const fileError = ref(false);
const error = ref('');
const feedback = ref('');
const query = ref('');
const level = ref('');
let cursor = 0, epoch = '', visibleAfter = 0;
let session: ReturnType<typeof connectRuntimeLog> | undefined;
const filtered = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase();
  return entries.value.filter(item => (!level.value || item.level === level.value)
    && (!needle || item.text.toLocaleLowerCase().includes(needle)));
});
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function start() {
  session?.close();
  error.value = '';
  loading.value = true;
  session = connectRuntimeLog(ctx.remote, result => {
    if (epoch !== result.epoch) { epoch = result.epoch; visibleAfter = 0; entries.value = []; }
    const previous = result.reset ? [] : entries.value;
    entries.value = [...previous, ...result.entries.filter(item => item.sequence > visibleAfter)].slice(-1000);
    cursor = result.cursor;
    recording.value = result.enabled;
    setFrontendRecording(result.enabled);
    writing.value = result.writing;
    fileError.value = result.fileError;
    loading.value = false;
    error.value = '';
  }, problem => {
    loading.value = false;
    error.value = problem instanceof Error ? problem.message : String(problem);
  });
}
async function toggle() {
  changing.value = true;
  try { await session?.setRecording(!recording.value); }
  catch (problem) { error.value = problem instanceof Error ? problem.message : String(problem); }
  finally { changing.value = false; }
}
async function toggleFile() {
  changing.value = true;
  try { await session?.setFileWriting(!writing.value); }
  catch (problem) { feedback.value = problem instanceof Error ? problem.message : String(problem); }
  finally { changing.value = false; }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(filtered.value.map(item => item.text).join('\n'));
    feedback.value = tr('已复制当前结果。', 'Copied matching logs.');
  } catch { feedback.value = tr('复制失败。', 'Could not copy the logs.'); }
}
function clearView() { visibleAfter = cursor; entries.value = []; feedback.value = ''; }
function onCardToggle(event: Event) {
  if (!(event.currentTarget instanceof HTMLDetailsElement)) return;
  if (event.currentTarget.open) {
    if (!session) start();
  } else {
    session?.close();
    session = undefined;
  }
}
onMounted(start);
onScopeDispose(() => session?.close());
</script>

<template>
  <section class="settings-section runtime-log" aria-labelledby="runtime-log-title">
    <details class="runtime-log-card" open @toggle="onCardToggle">
      <summary>
        <span id="runtime-log-title">{{ tr('运行日志', 'Runtime log') }}</span>
        <small>{{ tr('查看 Mono 日志', 'View Mono logs') }}</small>
      </summary>
      <div class="option-list runtime-log-options">
        <button type="button" class="option-row toggle-button" :aria-pressed="recording"
          :disabled="loading || changing || !!error" @click="toggle">{{ tr('记录本次会话', 'Record this session') }}</button>
        <button type="button" class="option-row toggle-button" :aria-pressed="writing"
          :disabled="loading || changing || !!error || !recording" @click="toggleFile">{{ tr('写入本地文件', 'Write to local file') }}</button>
      </div>
      <div v-if="fileError" class="runtime-log-file">
        <small role="status">{{ tr('部分日志未能写入。', 'Some logs could not be written.') }}</small>
      </div>
      <div class="runtime-console">
        <header class="runtime-console-header">
          <span class="runtime-console-count">CONSOLE ({{ filtered.length }})</span>
          <div class="runtime-console-actions">
            <button type="button" :disabled="!filtered.length" @click="copy">{{ tr('复制', 'Copy') }} {{ filtered.length }}</button>
            <button type="button" :disabled="!entries.length" @click="clearView">{{ tr('清空视图', 'Clear view') }}</button>
          </div>
        </header>
        <div class="runtime-console-controls">
          <input v-model="query" type="search" :aria-label="tr('搜索日志', 'Search logs')"
            :placeholder="tr('搜索当前会话的日志', 'Search this session’s logs')">
          <div class="runtime-console-filters">
            <label><span>{{ tr('级别', 'Level') }}</span>
              <select v-model="level">
                <option value="">{{ tr('全部', 'All') }}</option>
                <option value="debug">DEBUG</option><option value="info">INFO</option><option value="warn">WARN</option><option value="error">ERROR</option>
              </select>
            </label>
          </div>
        </div>
        <small v-if="feedback" role="status" class="runtime-console-status">{{ feedback }}</small>
        <p v-if="loading" role="status" class="runtime-console-status">{{ tr('正在读取日志…', 'Loading logs…') }}</p>
        <div v-else-if="error" role="alert" class="runtime-console-status">
          <span>{{ tr('无法连接日志服务：', 'Runtime log unavailable: ') }}{{ error }}</span>
          <button type="button" @click="start">{{ tr('重试', 'Retry') }}</button>
        </div>
        <p v-else-if="!recording" class="runtime-console-status">{{ tr('已停止记录。终端仍照常输出。', 'Recording is off. Terminal output is unchanged.') }}</p>
        <p v-else-if="!filtered.length" class="runtime-console-status">{{ tr('没有匹配的日志。', 'No matching logs.') }}</p>
        <ol v-if="filtered.length" class="runtime-log-lines" :aria-label="tr('日志列表', 'Log entries')" tabindex="0">
          <li v-for="item in filtered" :key="item.sequence" :class="item.level">
            <time :datetime="new Date(item.at).toISOString()">{{ time.format(item.at) }}</time>
            <span class="runtime-log-level">{{ item.level }}</span>
            <span class="runtime-log-text">{{ item.text }}</span>
          </li>
        </ol>
      </div>
    </details>
  </section>
</template>

<style scoped>
.runtime-log { min-width: 0; }
.runtime-log-card { min-width: 0; border: 1px solid var(--smw-border); }
.runtime-log .runtime-log-options {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding-block: 4px;
}
.runtime-log-options .option-row { align-items: center; }
.runtime-log-options .option-row:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
.runtime-log-options .option-row:disabled { opacity: .5; cursor: default; }
.runtime-log-file { min-width: 0; padding-bottom: 4px; }
.runtime-log-file small { display: block; overflow-wrap: anywhere; color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.runtime-console-header {
  display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
}
.runtime-console-status { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.runtime-console {
  min-width: 0; padding: 10px; border: 1px solid var(--smw-border);
  border-radius: 9px; background: color-mix(in srgb, var(--smw-bg-input) 82%, var(--smw-bg-panel));
}
.runtime-console-count { letter-spacing: .08em; font: 600 11px/1.4 ui-monospace, Consolas, monospace; color: var(--smw-text-secondary); }
.runtime-console-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.runtime-console-controls { display: grid; gap: 6px; margin: 8px 0; }
.runtime-console-filters { display: grid; grid-template-columns: minmax(0, 1fr); }
.runtime-console-filters label {
  display: flex; justify-content: space-between; align-items: center; gap: 4px; min-width: 0;
  padding-inline: 8px; border: 1px solid var(--smw-border); border-radius: 6px; background: var(--smw-bg-panel);
  color: var(--smw-text-secondary); font: var(--smw-font-caption);
}
.runtime-console-filters select { min-width: 0; max-width: 72%; border: 0; padding: 4px; background: transparent; color: inherit; font: inherit; }
.runtime-console :is(input, button) {
  min-height: 28px; padding: 4px 8px; color: inherit; font: inherit;
  background: var(--smw-bg-panel); border: 1px solid var(--smw-border); border-radius: 6px;
}
.runtime-console button { border-radius: 999px; }
.runtime-console button:not(:disabled) { cursor: pointer; }
.runtime-console button:disabled { opacity: .5; }
.runtime-console-status { margin: 8px 0 4px; }
.runtime-console-status button { margin-inline-start: 6px; }
.runtime-log-lines {
  max-height: min(50vh, 420px); overflow: auto; margin: 0; padding: 4px; list-style: none;
  font: 12px/1.5 ui-monospace, Consolas, monospace;
}
.runtime-log-lines li { display: grid; grid-template-columns: max-content 5ch minmax(0, 1fr); gap: 8px; padding: 3px 0; }
.runtime-log-lines time { color: var(--smw-text-secondary); }
.runtime-log-level { text-transform: uppercase; color: var(--smw-text-secondary); }
.runtime-log-lines .error .runtime-log-level { color: var(--smw-color-danger, #b94a48); }
.runtime-log-text { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
