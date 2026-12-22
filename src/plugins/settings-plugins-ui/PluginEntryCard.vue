<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { translations } from '../ui-language/translations';
import { computed } from 'vue';
import type { RuntimeEntry } from '../../plugin-host/runtime-management/entries';
import { builtinDescription } from './descriptions';
const props = defineProps<{ entry: RuntimeEntry; english: boolean }>();
const item = computed(() => props.entry.package);
defineEmits<{ configure: [] }>();
const runtimeLabels: Record<string, readonly [string, string]> = {
  starting: ['启动中', 'Starting'], waiting: ['等待依赖', 'Waiting'],
  running: ['运行中', 'Running'], stopping: ['停止中', 'Stopping'],
  stopped: ['已停止', 'Stopped'], failed: ['启动失败', 'Failed'],
  'not-loaded': ['尚未加载', 'Not loaded'], stale: ['旧版本实例', 'Previous revision'],
};
</script>

<template>
  <details class="builtin-plugin">
    <summary>
      <span class="plugin-title">{{ translations.scope(item.manifest.id).t('name', item.manifest.name) }}</span>
      <svg class="expand-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m5 6 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <span v-if="translations.scope(item.manifest.id).t('description', builtinDescription(item.manifest.id, english) ?? '')" class="plugin-description">{{ translations.scope(item.manifest.id).t('description', builtinDescription(item.manifest.id, english) ?? '') }}</span>
      <code class="plugin-id">{{ item.manifest.id }}</code>
    </summary>
    <div class="plugin-details">
      <dl>
      <dt>{{ settingsText('source') }}</dt><dd>{{ item.trust === 'builtin' ? (settingsText('built.in')) : (settingsText('installed.plugin')) }}</dd>
      <dt>{{ settingsText('configuration') }}</dt><dd>{{ entry.configuredEnabled ? (settingsText('enabled')) : (settingsText('disabled')) }}</dd>
      <dt>{{ settingsText('runtime') }}</dt>
      <dd>{{ translations.scope('mono.plugin-status').t(entry.state, runtimeLabels[entry.state]?.[english ? 1 : 0] ?? entry.state) }}</dd>
      <template v-if="entry.state === 'failed'">
        <dt>{{ settingsText('reason') }}</dt>
        <dd>{{ settingsText('plugin.failed.to.start') }}</dd>
      </template>
      <dt>{{ settingsText('entry') }}</dt><dd><code>{{ entry.entryId }}</code></dd>
      <template v-if="entry.source"><dt>{{ settingsText('config.file') }}</dt><dd>{{ entry.source }}</dd></template>
      <dt>{{ settingsText('modules') }}</dt><dd><span v-for="module in item.manifest.modules" :key="module.id">{{ module.id }} · {{ module.runtime }}</span></dd>
      </dl>
      <button v-if="entry.installed && Object.keys(item.manifest.configSchema?.fields ?? {}).length" type="button" @click="$emit('configure')">{{ settingsText('configure') }}</button>
    </div>
  </details>
</template>

<style scoped>
.builtin-plugin.builtin-plugin { min-width: 0; padding: 0; border: 1px solid var(--smw-border); border-radius: var(--smw-overlay-radius, 10px); overflow: hidden; color: var(--smw-text-body); background: var(--smw-bg-input); }
.builtin-plugin.builtin-plugin > summary { display: flex; position: relative; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 4px; min-height: 108px; box-sizing: border-box; padding: 12px 28px 12px 12px; cursor: pointer; list-style: none; line-height: 1.3; }
.builtin-plugin.builtin-plugin > summary::after { display: none; }
.builtin-plugin.builtin-plugin > summary::-webkit-details-marker { display: none; }
.builtin-plugin.builtin-plugin > summary:hover { background: var(--smw-bg-hover); }
.builtin-plugin.builtin-plugin > summary:focus-visible { outline: 2px solid var(--smw-border-strong); outline-offset: -3px; border-radius: var(--smw-overlay-radius, 10px); }
.plugin-title { font: var(--smw-font-section-title);  }
.plugin-description { color: var(--smw-text-secondary); font: var(--smw-font-caption);  }
.plugin-id { max-width: 100%; margin-top: auto; padding: 2px 5px; border-radius: 4px; background: var(--smw-bg-input); color: var(--smw-text-secondary); font: var(--smw-font-caption);  overflow-wrap: anywhere; }
.expand-icon { transform: rotate(-90deg); position: absolute; right: 10px; top: 13px; color: var(--smw-icon-muted); }
[open] .expand-icon { transform: rotate(0); }
.builtin-plugin.builtin-plugin > .plugin-details { margin: 0; padding: 12px; border-top: 1px solid var(--smw-border); }
dl { display: grid; grid-template-columns: 52px minmax(0, 1fr); column-gap: 8px; row-gap: 8px; margin: 0; font: var(--smw-font-caption);  }
dt { color: var(--smw-text-secondary); }
dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
dd code { font: var(--smw-font-caption); }
dd span, dd small { display: block; }
button { margin-top: 12px; padding: 6px 12px; border: 1px solid var(--smw-border); border-radius: 6px; color: var(--smw-text-body); background: var(--smw-bg-input); font: var(--smw-font-control); }
</style>
