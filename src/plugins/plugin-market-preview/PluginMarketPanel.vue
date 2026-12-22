<script lang="ts">
import { shallowReactive, shallowRef as sharedRef } from 'vue';
import { createMarketLane } from './task-lane';

type PackageProgress = { received: number; total: number; verifying: boolean };
type PackageTask = { key: string; phase: 'queued' | 'download' | 'waiting-install' | 'install'; progress?: PackageProgress };
const packageTasks = shallowReactive(new Map<string, PackageTask>());
const withDownload = createMarketLane(3);
const withInstall = createMarketLane(1);
const readyPackages = sharedRef<ReadonlySet<string>>(new Set());
</script>

<script setup lang="ts">
import { Download } from '@lucide/vue';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import PluginDetailLayout from '../plugin-manager-ui/components/PluginDetailLayout.vue';
import PluginCardIcon from '../plugin-manager-ui/components/PluginCardIcon.vue';
import { usePluginContext } from '../remote-client/vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import { NOTIFICATIONS_SERVICE } from '../../plugin-host/ui/context';
import { installMarketPackage } from '../../plugin-host/package-management/packages';
import { hostClient } from '../../platform/host';
import { settingsText } from '../ui-language/settingsText';
import { marketAction } from './version';
import { installFromMarket } from './install-flow';

type Category = 'music-sources' | 'lyrics-backgrounds' | 'appearance-tools';
type Entry = {
  id: string; name: string; version: string; minHostVersion: string;
  author?: string; description?: string; iconWebp?: string;
  permissions: string[]; category: Category; channel: 'stable' | 'experimental';
  experimental?: boolean; downloadUrl: string; sha256: string; size: number;
};
type Catalog = { schemaVersion: 1; plugins: Entry[]; downloaded?: [string, string, string][] };
type Installed = { pluginId: string; revision: string };

const tabs = ['info', 'permissions', 'version'] as const;
const ctx = usePluginContext();
const { notify } = useNotifications();
const notifications = inject(NOTIFICATIONS_SERVICE);
const nativeDownload = hostClient.capabilities.nativeWindows;
const entries = shallowRef<Entry[]>([]);
const selected = shallowRef<Entry>();
const props = defineProps<{ query?: string; refreshToken?: number; searchLabelKey?: string; setDetailMode?: (active: boolean) => void; setRefreshing?: (active: boolean) => void; installedVersions?: ReadonlyMap<string, string>; completeInstall?: (item: Installed) => Promise<void> }>();
const tab = ref<typeof tabs[number]>('info');
const busy = ref(false);
const failed = ref(false);
const loaded = ref(false);
let savedScrollTop = 0;
let scrollArea: HTMLElement | null = null;
let previousFocus: HTMLElement | undefined;
let request: AbortController | undefined;

const t = (key: string) => settingsText('ui.plugins.market.' + key);
const tabLabel = (key: typeof tabs[number]) => settingsText('ui.plugins.detail.' + key);
const labeledTabs = computed(() => tabs.map(id => ({ id, label: tabLabel(id) })));
function chooseTab(id: string) {
  const key = tabs.find(key => key === id);
  if (key) tab.value = key;
}
const installedVersion = (entry: Entry) => props.installedVersions?.get(entry.id);
const action = (entry: Entry) => marketAction(entry.version, installedVersion(entry));
const versionText = (entry: Entry) => {
  const local = installedVersion(entry);
  if (local === undefined) return 'v' + entry.version;
  return action(entry) === 'download-update' ? 'v' + local + ' → v' + entry.version : 'v' + local;
};
const sizeUnits = ['B', 'KB', 'MB', 'GB'] as const;
const sizeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function packageSize(bytes: number) {
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < sizeUnits.length - 1) {
    size /= 1024;
    unit++;
  }
  return sizeNumber.format(size) + ' ' + sizeUnits[unit];
}
const rowKey = (entry: Entry) => entry.id + ':' + entry.channel;
const fileKey = (entry: Entry) => JSON.stringify([entry.id, entry.version, entry.channel]);
const readyToInstall = (entry: Entry) => nativeDownload && readyPackages.value.has(fileKey(entry));
const taskFor = (entry: Entry) => {
  const task = packageTasks.get(entry.id);
  return task?.key === rowKey(entry) ? task : undefined;
};
function setTask(entry: Entry, phase: PackageTask['phase'], progress?: PackageProgress) {
  packageTasks.set(entry.id, { key: rowKey(entry), phase, progress });
}
const progressPercent = (entry: Entry) => {
  const progress = taskFor(entry)?.progress;
  if (!progress || progress.total <= 0) return undefined;
  return Math.max(0, Math.min(100, Math.floor(progress.received * 100 / progress.total)));
};
const downloadLabel = (entry: Entry) => {
  const task = taskFor(entry);
  if (task?.phase === 'queued') return t('download-queued');
  if (task?.phase === 'download') {
    if (task.progress?.verifying) return t('verifying');
    const percent = progressPercent(entry);
    return percent === undefined ? t('downloading') : t('download-progress').replace('{percent}', String(percent));
  }
  if (task?.phase === 'waiting-install') return t('install-queued');
  if (task?.phase === 'install') return t('installing');
  if (readyToInstall(entry)) return t(action(entry) === 'download-update' ? 'install-update' : 'install');
  return t(action(entry));
};
const downloadAttrs = (entry: Entry) => {
  if (!nativeDownload) return { href: entry.downloadUrl, target: '_blank', rel: 'noopener noreferrer' };
  const task = taskFor(entry);
  const percent = progressPercent(entry);
  return { type: 'button', disabled: packageTasks.has(entry.id), 'aria-busy': Boolean(task),
    style: task?.phase === 'download' && percent !== undefined ? { '--market-download-fill': percent + '%' } : undefined };
};

async function download(entry: Entry) {
  if (!nativeDownload || packageTasks.has(entry.id) || action(entry) === 'installed') return;
  const gateway = ctx.get('mono.remote-client');
  if (!gateway) {
    notify(t('download-failed'), 'error');
    return;
  }
  const params = { pluginId: entry.id, version: entry.version, channel: entry.channel };
  setTask(entry, 'queued');
  let installing = false;
  try {
    await installFromMarket(readyToInstall(entry), {
      download: () => withDownload(async () => {
        setTask(entry, 'download');
        const downloadGateway = gateway;
        const tracking = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        async function poll() {
          if (tracking.signal.aborted) return;
          try {
            const next = await downloadGateway.call<PackageProgress | null>('mono.plugin-manager-host-service', 'marketDownloadProgress', { pluginId: entry.id }, {
              signal: tracking.signal, timeoutMs: 2_000,
            });
            if (next && !tracking.signal.aborted) setTask(entry, 'download', next);
          } catch {
            // Progress is best-effort; only the download call decides success.
          } finally {
            if (!tracking.signal.aborted) timer = setTimeout(() => void poll(), 400);
          }
        }
        try {
          const pending = downloadGateway.call<{ fileName: string }>('mono.plugin-manager-host-service', 'downloadMarketPackage', params, { timeoutMs: 30_000 });
          timer = setTimeout(() => void poll(), 150);
          await pending;
          readyPackages.value = new Set([...readyPackages.value, fileKey(entry)]);
        } finally {
          tracking.abort();
          if (timer !== undefined) clearTimeout(timer);
        }
      }),
      install() {
        setTask(entry, 'waiting-install');
        return withInstall(async () => {
          installing = true;
          setTask(entry, 'install');
          const result = await installMarketPackage(ctx, params);
          await props.completeInstall?.(result);
          return result;
        });
      },
    });
    notifications?.value?.showNotification({ message: entry.name + ': ' + t('install-complete'), type: 'success' });
  } catch (error) {
    console.warn('[plugin-market] Package operation failed', error);
    notifications?.value?.showNotification({ message: entry.name + ': ' + t(installing ? 'install-failed' : 'download-failed'), type: 'error' });
    if (installing) void load();
  } finally {
    packageTasks.delete(entry.id);
  }
}
const isExperimental = (entry: Entry) => entry.experimental || entry.channel === 'experimental';
const visible = computed(() => {
  const needle = (props.query ?? '').trim().toLocaleLowerCase();
  return needle ? entries.value.filter(entry =>
    [entry.name, entry.author, entry.id, entry.description].some(value => value?.toLocaleLowerCase().includes(needle)),
  ) : entries.value;
});

async function load(refresh = false) {
  if (request) return;
  const current = new AbortController();
  request = current;
  props.setRefreshing?.(true);
  busy.value = true;
  failed.value = false;
  try {
    const gateway = ctx.get('mono.remote-client');
    if (!gateway) throw new Error('Marketplace gateway unavailable');
    const catalog = await gateway.call<Catalog>(
      'mono.plugin-manager-host-service', 'readMarketCatalog', { refresh }, { signal: current.signal, timeoutMs: 28_000 },
    );
    if (current.signal.aborted) return;
    if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.plugins)) throw new Error('Invalid catalog');
    entries.value = catalog.plugins;
    if (nativeDownload) readyPackages.value = new Set((catalog.downloaded ?? []).map(entry => JSON.stringify(entry)));
    loaded.value = true;
    if (refresh) notify(t('refreshed'), 'success');
  } catch (error) {
    if (!current.signal.aborted) {
      console.warn('[plugin-market] Could not read the catalog', error);
      failed.value = true;
      if (refresh) notify(t('refresh-error'), 'error');
    }
  } finally {
    if (!current.signal.aborted) {
      busy.value = false;
      props.setRefreshing?.(false);
    }
    if (request === current) request = undefined;
  }
}

function open(entry: Entry, event: MouseEvent) {
  previousFocus = event.currentTarget as HTMLElement;
  scrollArea = previousFocus.closest('.plugin-list-scroll');
  savedScrollTop = scrollArea?.scrollTop ?? 0;
  tab.value = 'info';
  selected.value = entry;
  props.setDetailMode?.(true);
}
async function close() {
  selected.value = undefined;
  props.setDetailMode?.(false);
  await nextTick();
  if (scrollArea) scrollArea.scrollTop = savedScrollTop;
  previousFocus?.focus({ preventScroll: true });
}

onMounted(() => void load());
watch(() => props.refreshToken, () => void load(true));
onBeforeUnmount(() => {
  request?.abort();
  props.setRefreshing?.(false);
  if (selected.value) props.setDetailMode?.(false);
});
</script>

<template>
  <div class="market" :class="{ 'market-is-detail': selected }">
    <div v-show="!selected" class="market-list">
      <p v-if="busy && !loaded" class="message" role="status">{{ t('loading') }}</p>
      <p v-if="failed" class="message" role="alert">{{ t(loaded ? 'refresh-failed' : 'load-failed') }}</p>
      <p v-if="loaded && !visible.length" class="message" role="status">{{ t(entries.length ? 'no-matches' : 'empty') }}</p>
      <div v-if="visible.length" class="market-grid">
        <article v-for="entry in visible" :key="rowKey(entry)" class="market-card">
          <button class="card-main" type="button" @click="open(entry, $event)">
            <span class="card-heading">
              <PluginCardIcon :manifest="entry" />
              <span class="card-title"><strong>{{ entry.name }}</strong><small v-if="entry.author">{{ entry.author }}</small></span>
              <small v-if="isExperimental(entry)" class="badge">{{ settingsText('ui.plugins.experimental') }}</small>
            </span>
            <span class="card-description" :title="entry.description">{{ entry.description || settingsText('ui.plugins.detail.no-info') }}</span>
          </button>
          <footer><small class="package-meta">{{ versionText(entry) }} <span :title="t('download-size')">· {{ packageSize(entry.size) }}</span></small>
            <span v-if="action(entry) === 'installed'" class="installed-status">{{ settingsText('ui.plugins.installed') }}</span>
            <component v-else :is="nativeDownload ? 'button' : 'a'" class="download" v-bind="downloadAttrs(entry)"
              :aria-label="downloadLabel(entry) + ': ' + entry.name" @click="download(entry)">{{ downloadLabel(entry) }}</component>
          </footer>
        </article>
      </div>
    </div>
    <PluginDetailLayout v-if="selected" :plugin="selected" :tabs="labeledTabs" :active-tab="tab"
      :back-label="t('back')" @back="close" @select="chooseTab">
      <template #action>
        <small v-if="isExperimental(selected)" class="badge">{{ settingsText('ui.plugins.experimental') }}</small>
        <span v-if="action(selected) === 'installed'" class="installed-status">{{ settingsText('ui.plugins.installed') }}</span>
        <component v-else :is="nativeDownload ? 'button' : 'a'" class="download" v-bind="downloadAttrs(selected)"
          @click="download(selected)">
          <Download :size="15" aria-hidden="true" />{{ downloadLabel(selected) }}
        </component>
      </template>
      <section class="plugin-detail-panel" :aria-label="tabLabel(tab)">
        <template v-if="tab === 'info'">
          <p>{{ selected.description || settingsText('ui.plugins.detail.no-info') }}</p>
        </template>
        <template v-else-if="tab === 'permissions'">
          <p v-if="!selected.permissions.length">{{ settingsText('ui.this.plugin.declares.no.additional.permissions') }}</p>
          <template v-else>
            <p class="detail-hint">{{ t('requested-hint') }}</p>
            <table>
              <thead><tr><th scope="col">{{ tabLabel('permissions') }}</th></tr></thead>
              <tbody><tr v-for="permission in [...new Set(selected.permissions)]" :key="permission">
                <th scope="row"><code>{{ permission }}</code></th>
              </tr></tbody>
            </table>
          </template>
        </template>
        <dl v-else>
          <dt>{{ tabLabel('version') }}</dt><dd>{{ selected.version }}</dd>
          <dt>{{ t('download-size') }}</dt><dd>{{ packageSize(selected.size) }}</dd>
          <dt>{{ settingsText('ui.plugins.detail.min-host') }}</dt><dd>{{ selected.minHostVersion }}</dd>
          <dt>{{ settingsText('ui.plugins.detail.id') }}</dt><dd><code>{{ selected.id }}</code></dd>
        </dl>
      </section>
    </PluginDetailLayout>
  </div>
</template>

<style scoped>
.market { min-width: 0; }
.market-is-detail { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; }
.market-list { display: grid; gap: 14px; }
.card-heading, footer, .download { display: flex; align-items: center; gap: 8px; }
button, .download { border: 1px solid var(--smw-border); border-radius: 7px; color: inherit; background: var(--smw-bg-panel); font: var(--smw-font-control); }
button, .download { padding: 6px 9px; cursor: pointer; }
button:disabled { cursor: default; opacity: .6; }
button[aria-pressed="true"], button:not(:disabled):hover, .download:hover { background: color-mix(in srgb, var(--smw-button-primary) 16%, var(--smw-bg-panel)); }
button:focus-visible, a:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
.market-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.market-card, .message { min-width: 0; border: 1px solid var(--smw-border); border-radius: 9px; padding: 12px; background: color-mix(in srgb, var(--smw-bg-panel) 57%, transparent); }
.market-card { display: grid; gap: 6px; }
.card-main { display: grid; gap: 9px; min-width: 0; text-align: start; border: 0; background: transparent; padding: 4px; }
.card-heading { min-width: 0; }
.card-title { min-width: 0; flex: 1; display: grid; gap: 2px; }
.card-title strong, .card-title small, .card-description { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
small, .card-description, .message { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.badge { flex: none; padding: 4px 6px; border-radius: 5px; background: color-mix(in srgb, #c68a39 19%, var(--smw-bg-panel)); }
footer { border-block-start: 1px solid var(--smw-border-soft, var(--smw-border)); padding-top: 7px; }
footer { justify-content: space-between; }
.package-meta { min-width: 0; }
.package-meta span { white-space: nowrap; }
.download { width: fit-content; text-decoration: none; }
.download[aria-busy="true"] {
  opacity: 1; color: var(--smw-text-secondary); font-variant-numeric: tabular-nums;
  background: linear-gradient(90deg,
    color-mix(in srgb, var(--smw-button-primary) 15%, transparent) var(--market-download-fill, 0%),
    transparent var(--market-download-fill, 0%)), var(--smw-bg-panel);
}
.installed-status {
  display: inline-flex; align-items: center; min-height: 32px; padding-inline: 9px;
  color: var(--smw-text-secondary); font: var(--smw-font-control); white-space: nowrap;
}
.message { margin: 0; }
.plugin-detail-panel > p.detail-hint { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
@container (max-width: 900px) { .market-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (max-width: 550px) { .market-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
