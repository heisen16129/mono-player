<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, shallowRef, ref, useId, watch } from 'vue';
import type { ConfigField, ConfigSnapshot, ConfigValue, ConfigValues } from '../../../src/mono-web/contracts/src/config';
import { LIBRARY_WALL_SEAM_STYLE_LOOKS } from '../../../src/mono-web/contracts/src/paperSwatches';
import type { ConnectionService } from '../../../src/mono-web/src/plugins/connection/service';
import { createPackageSettingsQueue } from './settingsQueue';
import { mono } from '../package.json';

const props = defineProps<{
  connection: ConnectionService;
  preview: (key: string, value?: number) => void;
}>();
const keys = [
  'wallLight', 'wallWindows', 'homeFiniteWall', 'collectionEdges', 'collectionTilt',
  'seamDirection', 'seamClear', 'seamStyle', 'backdropLyrics', 'backdropBlur',
  'wallLighting', 'wallBrightness', 'posterTint', 'posterTintStrength',
] as const;
const fields: Record<string, ConfigField> = mono.plugin.configSchema.fields;
const snapshot = shallowRef<ConfigSnapshot>();
const writable = ref(false);
const error = ref('');
const open = ref(true);
const id = useId();
const pending = reactive(new Map<string, ConfigValue>());
const fieldErrors = reactive(new Map<string, string>());
const drafts = reactive(new Map<string, number>());
const values = computed(() => ({ ...snapshot.value?.value, ...Object.fromEntries(pending) }));
const valueOf = (key: string) => drafts.get(key) ?? values.value[key] ?? fields[key].default;
type Row = { key: string; field: ConfigField };
const groups = computed(() => {
  const result: Array<{ key: string; switches?: Row[]; row?: Row }> = [];
  for (const key of keys) {
    const field = fields[key];
    const when = field.type === 'number' ? field.range?.visibleWhen : undefined;
    if (when && valueOf(when.key) !== when.equals) continue;
    const row = { key, field };
    if (field.type === 'boolean' || key === 'wallLighting') {
      const switches = result.at(-1)?.switches;
      if (switches) switches.push(row);
      else result.push({ key, switches: [row] });
    } else result.push({ key, row });
  }
  return result;
});
watch(groups, visible => {
  for (const key of drafts.keys()) if (!visible.some(group => group.row?.key === key)) cancelPreview(key);
});
const queueSave = createPackageSettingsQueue();
const lifetime = new AbortController();
let stopWatching: (() => void) | undefined;

const read = () => props.connection.request<ConfigSnapshot>('config.get', {}, { signal: lifetime.signal });
function accept(next: ConfigSnapshot) {
  if (!lifetime.signal.aborted && (!snapshot.value || next.revision >= snapshot.value.revision)) snapshot.value = next;
}
onMounted(async () => {
  try {
    const { permissions } = await props.connection.request<{ permissions: string[] }>('host.describe', {}, { signal: lifetime.signal });
    if (!permissions.includes('config.read')) throw new Error('Configuration access unavailable');
    const stop = await props.connection.watchOwnConfig?.(() => { void read().then(accept).catch(() => {}); }).catch(() => undefined);
    if (lifetime.signal.aborted) { stop?.(); return; }
    stopWatching = stop;
    accept(await read());
    if (!lifetime.signal.aborted) writable.value = permissions.includes('config.write');
  } catch {
    if (!lifetime.signal.aborted) error.value = '无法读取 Folia 设置';
  }
});
onBeforeUnmount(() => {
  lifetime.abort();
  stopWatching?.();
  for (const key of drafts.keys()) props.preview(key);
});

function previewNumber(key: string, event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  if (!writable.value || pending.has(key) || !Number.isFinite(value)) return;
  drafts.set(key, value);
  props.preview(key, value);
}

function cancelPreview(key: string) {
  if (drafts.delete(key)) props.preview(key);
}

function toggle() {
  if (open.value) for (const key of drafts.keys()) cancelPreview(key);
  open.value = !open.value;
}

function rangeFill(row: Row) {
  if (row.field.type !== 'number') return '0%';
  const min = row.field.minimum ?? 0;
  const max = row.field.maximum ?? 100;
  return (max > min ? Math.max(0, Math.min(100, (Number(valueOf(row.key)) - min) * 100 / (max - min))) : 0) + '%';
}

function commitRange(key: string, event: Event) {
  const slider = event.target as HTMLInputElement;
  void save(key, slider.valueAsNumber, slider);
}

function switchIsOn(key: string) {
  const value = valueOf(key);
  return key === 'wallLighting' ? value === 'on' : value === true;
}

function toggleSwitch(key: string) {
  const enabled = switchIsOn(key);
  void save(key, key === 'wallLighting' ? (enabled ? 'off' : 'on') : !enabled);
}

async function save(key: string, value: ConfigValue, slider?: HTMLInputElement) {
  if (!writable.value || pending.has(key)) return;
  pending.set(key, value);
  fieldErrors.delete(key);
  try {
    accept(await queueSave({
      read: () => props.connection.request<ConfigSnapshot>('config.get', {}),
      write: (current, next: ConfigValues) => props.connection.request<ConfigSnapshot>('config.set', {
        packageRevision: current.packageRevision, revision: current.revision, value: next,
      }),
    }, key, value));
  } catch {
    if (!lifetime.signal.aborted) fieldErrors.set(key, '此设置保存失败，已恢复原值');
  } finally {
    pending.delete(key);
    if (!lifetime.signal.aborted) {
      cancelPreview(key);
      if (slider) slider.value = String(valueOf(key));
    }
  }
}
</script>

<template>
  <section class="settings-card folia-wall-preferences">
    <button class="heading" type="button" :aria-expanded="open" :aria-controls="id + '-body'" @click="toggle">
      墙面 <span class="arrow" aria-hidden="true"></span>
    </button>
    <fieldset :id="id + '-body'" v-show="open" class="body" :disabled="!writable">
      <template v-for="group in groups" :key="group.key">
        <div v-if="group.switches" class="switches">
          <button v-for="{ key, field } in group.switches" :key="key" type="button" role="switch"
            :aria-checked="switchIsOn(key)" :disabled="pending.has(key)" @click="toggleSwitch(key)">
            {{ field.title }} <span class="dot" aria-hidden="true"></span>
          </button>
        </div>
        <template v-else-if="group.row">
          <div v-if="group.row.field.type === 'string'" class="option-group">
            <span :id="id + '-' + group.key">{{ group.row.field.title }}</span>
            <template v-if="group.row.field.choiceCards">
              <p v-if="valueOf('seamClear')" class="help">{{ group.row.field.choiceCards.disabledHint }}</p>
              <div class="swatches" role="group" :aria-labelledby="id + '-' + group.key">
                <button v-for="option in group.row.field.options" :key="option.id" type="button"
                  :aria-pressed="valueOf(group.key) === option.id"
                  :disabled="!option.available || Boolean(valueOf('seamClear')) || pending.has(group.key)"
                  @click="save(group.key, option.id)">
                  <span class="swatch" aria-hidden="true"
                    :style="option.swatch && { background: LIBRARY_WALL_SEAM_STYLE_LOOKS[option.swatch].surface,
                      color: LIBRARY_WALL_SEAM_STYLE_LOOKS[option.swatch].ink ?? undefined }">{{ group.row.field.choiceCards.glyph }}</span>
                  {{ option.name }}
                </button>
              </div>
            </template>
            <div v-else class="segments" role="group" :aria-labelledby="id + '-' + group.key">
              <button v-for="option in group.row.field.options" :key="option.id" type="button"
                :aria-pressed="valueOf(group.key) === option.id" :disabled="!option.available || pending.has(group.key)"
                @click="save(group.key, option.id)">{{ option.name }}</button>
            </div>
          </div>
          <div v-else-if="group.row.field.type === 'number'" class="range-row">
            <label :for="id + '-' + group.key">{{ group.row.field.title }}</label>
            <input :id="id + '-' + group.key" type="range" :min="group.row.field.minimum" :max="group.row.field.maximum"
              :step="group.row.field.range?.step" :value="Number(valueOf(group.key))" :disabled="pending.has(group.key)"
              :style="{ '--track-fill': rangeFill(group.row) }"
              :aria-valuetext="group.row.field.range?.unit === 'percent' ? valueOf(group.key) + '%' : undefined"
              @input="previewNumber(group.key, $event)" @change="commitRange(group.key, $event)"
              @pointercancel="cancelPreview(group.key)" @keydown.esc.stop="cancelPreview(group.key)"
              @blur="!pending.has(group.key) && cancelPreview(group.key)">
            <output :for="id + '-' + group.key">{{ valueOf(group.key) }}{{ group.row.field.range?.unit === 'percent' ? '%' : '' }}</output>
            <button class="reset" type="button" :aria-label="'重置' + group.row.field.title" :title="'重置' + group.row.field.title"
              :disabled="pending.has(group.key) || valueOf(group.key) === group.row.field.default"
              @click="save(group.key, group.row.field.default)">
              <span class="reset-arrow" aria-hidden="true"></span>
            </button>
          </div>
        </template>
      </template>
      <p v-if="error" class="help" role="status">{{ error }}</p>
      <p v-for="[key, message] in fieldErrors" :key="key" class="help" role="status">{{ fields[key].title }}，{{ message }}</p>
    </fieldset>
  </section>
</template>

<style scoped>
.settings-card {
  container-type: inline-size;
  min-width: 0;
  border: 1px solid var(--smw-border);
  border-radius: var(--smw-overlay-radius, 10px);
  background: var(--smw-bg-panel);
  color: var(--smw-text-primary);
  font: 12px/1.35 var(--smw-font-sans, system-ui), sans-serif;
}
.settings-card button { font: inherit; color: inherit; cursor: pointer; }
.settings-card :focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
.settings-card :disabled { cursor: default; }
.settings-card button:disabled { opacity: .55; }
.settings-card button:not(:disabled):hover { background: var(--smw-bg-hover); }
.settings-card button[aria-pressed="true"],
.settings-card button[aria-checked="true"] { background: var(--smw-bg-selected); }

.settings-card .heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 40px;
  padding: 8px 11px;
  border: 0;
  border-radius: var(--smw-overlay-radius, 10px);
  background: transparent;
  text-align: left;
  font-weight: 700;
}
.arrow {
  flex: 0 0 auto;
  box-sizing: content-box;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid var(--smw-icon-muted, var(--smw-text-secondary));
  border-bottom: 1.5px solid var(--smw-icon-muted, var(--smw-text-secondary));
  transform: rotate(-45deg);
}
[aria-expanded="true"] .arrow { transform: rotate(45deg); }
.body { display: grid; gap: 9px; min-inline-size: 0; margin: 0; padding: 0 11px 11px; border: 0; }
.option-group { display: grid; gap: 5px; min-width: 0; }
.help { margin: 0; color: var(--smw-text-secondary); }

.segments {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
}
.segments button {
  min-height: 35px;
  padding: 5px 3px;
  border: 0;
  background: var(--smw-bg-input);
  overflow-wrap: anywhere;
}
.segments button + button { border-inline-start: 1px solid var(--smw-border); }
.segments button[aria-pressed="true"] { font-weight: 700; }
.segments button:focus-visible { outline-offset: -2px; }

.range-row, .switches button {
  min-width: 0;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
}
.range-row {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(65px, 100px) minmax(0, 1fr) 46px 24px;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  padding: 8px 10px;
}
.range-row input {
  appearance: none;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 8px;
  margin: 0;
  border: 1px solid var(--smw-border);
  border-radius: 999px;
  background: linear-gradient(to right, var(--smw-button-primary) 0 var(--track-fill),
    var(--smw-bg-panel) var(--track-fill) 100%);
}
.range-row input::-webkit-slider-thumb {
  appearance: none;
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.range-row input::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.range-row output { text-align: end; font-variant-numeric: tabular-nums; }

.settings-card .reset {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--smw-border);
  border-radius: 50%;
  background: var(--smw-bg-input);
  color: var(--smw-text-secondary);
}
.settings-card .reset:not(:disabled):hover { border-color: var(--smw-button-primary); }
.reset-arrow {
  position: relative;
  box-sizing: border-box;
  width: 11px;
  height: 11px;
  border: 1px solid currentColor;
  border-left-color: transparent;
  border-radius: 50%;
}
.reset-arrow::before {
  content: '';
  position: absolute;
  inset: -2px auto auto -1px;
  width: 4px;
  height: 4px;
  border-bottom: 1px solid currentColor;
  border-left: 1px solid currentColor;
}

.switches { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.switches > button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.switches button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 39px;
  padding: 6px 11px;
  text-align: start;
}
.dot { flex: 0 0 8px; height: 8px; border-radius: 50%; background: var(--smw-text-secondary); }
[aria-checked="true"] .dot { background: var(--smw-button-primary); }

.swatches {
  --bg-color: var(--smw-bg-panel);
  --text-primary: var(--smw-text-primary);
  --text-accent: var(--smw-button-primary);
  --text-secondary: var(--smw-text-secondary);
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 8px;
}
.swatches button {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding: 5px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
}
.swatches button[aria-pressed="true"] { border-color: var(--smw-button-primary); }
.swatch {
  display: grid;
  place-items: center;
  min-height: 45px;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  font-weight: 700;
}

@container (max-width: 320px) {
  .range-row { grid-template-columns: minmax(58px, 88px) minmax(24px, 1fr) 37px 24px; gap: 6px; padding-inline: 6px; }
}
@container (max-width: 260px) {
  .body { padding-inline: 8px; }
  .switches { grid-template-columns: minmax(0, 1fr); }
}
</style>
