<script setup lang="ts">
import { Ellipsis, Plus, RefreshCw, Search } from '@lucide/vue';
import { useNotifications } from '../../notifications/composables/useNotifications';
import { useScrollingState } from '../../../composables/useScrollingState';
import { hasStandalonePluginPage, standalonePluginPage } from '../utils/pluginPages';
import { createPluginManagerPageService } from '../services/pageService';
import { getPluginManagerPreview, resolvePackagePreview, type OpenPackageRequest } from '../services/preview';
import { declaresHomeLayout, homeLayoutAddress } from '../../ui-slots/replacementAddress';
import { getReplacementChoices, replacementPluginId, type ReplacementChoice } from '../../content/replacementChoices';
import { INTERFACE_SWITCH_SERVICE } from '../../content/external-pages/interfaceSwitch';
import { pluginPagePackages, filterPluginPagePackages } from '../utils/pluginPageCatalog';
import { pluginManagementCall } from '../../../plugin-host/management/call';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../../base-dialog/index';
const ctx = usePluginContext();
const BaseDialog = ctx['mono.base.dialog'].component;
import { settingsText } from '../../ui-language/settingsText';
import { getErrorMessage } from '../../../utils/error';
import { computed, inject, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useFileSelection } from '../../storage-files/vue';
const { selectFiles } = useFileSelection();
import { authorizedReplacementAddress, legacyPageReplacementPermission, pageReplacementPermission } from '../../ui-slots/replacementAddress';
import { authorizeHostPackage, disableHostPackage, installHostPackage, listHostPackages, uninstallHostPackage, type HostPackage } from '../../../plugin-host/package-management/packages';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import PluginDetails from './PluginDetails.vue';
import PluginBackBar from './PluginBackBar.vue';
import PluginEnableSwitch from './PluginEnableSwitch.vue';
import PluginCardIcon from './PluginCardIcon.vue';
import PluginPageTab from './PluginPageTab.vue';
import { SlotOutlet, useOwnedListSlot, useKeyedSlotEntry } from '../../ui-slots/renderer';
import { activeWindowShellKey, disableWithWindowShell, ownsWindowShell, waitForPreviewClose } from '../../content/external-pages/activeWindowShell';
import { pluginManagerFields } from '../../../components/plugins/configFields';
import { closeLyricsPageSession } from '../../../plugin-host/pages/lyricsSession';
import {startBackground,canStartBackground} from '../../../plugin-host/runtime-management/background';
import { getPluginManagerState } from '../services/state';

const state = getPluginManagerState(ctx);
const snapshot = shallowRef(state.getSnapshot());
onScopeDispose(state.subscribe(() => { snapshot.value = state.getSnapshot(); }));
const packages = computed(() => snapshot.value.packages);
const replacementChoices = getReplacementChoices();
const replacementRevision = ref(0);
onScopeDispose(replacementChoices.subscribe(() => { replacementRevision.value++; }));
const activeHomePluginId = computed(() => {
  void replacementRevision.value;
  return replacementPluginId(replacementChoices.get(homeLayoutAddress));
});
function replacementOptions(item: HostPackage) {
  void replacementRevision.value;
  if (item.desired !== 'enabled' || item.dataVersion !== item.manifest.dataVersion) return [];
  return item.manifest.modules.filter(module => module.runtime === 'isolated-web').flatMap(module =>
    (module.uiSlots ?? []).flatMap(spec => {
      const pluginId = item.manifest.id;
      const target = authorizedReplacementAddress(spec, item.grants);
      return target ? [{ target, label: spec.label, choice: { pluginId, moduleId: module.id, slotId: spec.id } }] : [];
    }));
}
function selectReplacement(target: string, choice: ReplacementChoice) {
  try { replacementChoices.set(target, choice); }
  catch (error) { notify(getErrorMessage(error), 'error'); }
}
async function restoreDefaultHome(pluginId: string) {
  if (activeHomePluginId.value !== pluginId) return;
  await act(async () => {
    await ctx['mono.remote-client'].call(INTERFACE_SWITCH_SERVICE, 'restoreDefaultInterface', { expectedPluginId: pluginId });
  }, '恢复 Mono 默认主页失败');
}
const installedVersions = computed(() => new Map(packages.value.map(item => [item.manifest.id, item.manifest.version])));
const pagePackages = computed(() => pluginPagePackages(packages.value));
const showExperimental = ref(false);
const selectedTab = ref('installed');
const tabEntries = useOwnedListSlot('plugins.tabs');
const activeTabPanel = useKeyedSlotEntry('plugins.tab', () => selectedTab.value);
function selectTab(id: string) {
  if (id === 'installed' || tabEntries.value.some(entry => entry.bindings.id === id)) selectedTab.value = id;
}
watch([tabEntries, activeTabPanel], () => {
  if (selectedTab.value !== 'installed' && (!activeTabPanel.value || !tabEntries.value.some(entry => entry.bindings.id === selectedTab.value))) {
    selectedTab.value = 'installed';
  }
}, { flush: 'post' });
function tabKeydown(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next]?.click();
  tabs[next]?.focus();
}
const query = ref('');
const tabQueries = ref<Record<string, string>>({});
const tabRefreshToken = ref(0);
const refreshingTab = ref('');
const tabRefreshing = computed(() => refreshingTab.value === selectedTab.value);
const setTabRefreshing = computed(() => {
  const id = selectedTab.value;
  return (active: boolean) => {
    if (active && selectedTab.value === id) refreshingTab.value = id;
    if (!active && refreshingTab.value === id) refreshingTab.value = '';
  };
});
const refreshLabel = computed(() => settingsText(tabRefreshing.value ? 'ui.plugins.market.refreshing' : 'ui.refresh'));
const tabDetailOwner = ref('');
const tabDetailOpen = computed(() => tabDetailOwner.value === selectedTab.value);
const setTabDetailMode = computed(() => {
  const id = selectedTab.value;
  return (active: boolean) => {
    if (active && selectedTab.value === id) tabDetailOwner.value = id;
    if (!active && tabDetailOwner.value === id) tabDetailOwner.value = '';
  };
});

const tabSearchKey = computed(() => {
  if (selectedTab.value === 'installed') return 'ui.plugins.search';
  const key = activeTabPanel.value?.bindings.searchLabelKey;
  return typeof key === 'string' ? key : undefined;
});
const toolbarQuery = computed({
  get: () => selectedTab.value === 'installed' ? query.value : (tabQueries.value[selectedTab.value] ?? ''),
  set: value => {
    if (selectedTab.value === 'installed') query.value = value;
    else tabQueries.value[selectedTab.value] = value;
  },
});
function refreshActiveTab() {
  if (selectedTab.value === 'installed') void act(refresh);
  else ++tabRefreshToken.value;
}
const manager = ref<HTMLElement>();
const { isScrolling: installedScrolling, showScrolling: showInstalledScrolling } = useScrollingState();
const { isScrolling: marketScrolling, showScrolling: showMarketScrolling } = useScrollingState();
const pluginList = ref<HTMLElement>();
const detailId = ref('');
const detailTab = ref<'info' | 'settings'>('info');
const detail = computed(() => pagePackages.value.find(item => item.manifest.id === detailId.value));
let savedScrollTop = 0;

function openDetails(item: HostPackage, tab: 'info' | 'settings' = 'info') {
  savedScrollTop = pluginList.value?.scrollTop ?? 0;
  detailTab.value = tab;
  detailId.value = item.manifest.id;
  void nextTick(() => { if (manager.value) manager.value.scrollTop = 0; });
}

function closeDetails() {
  const id = detailId.value;
  detailId.value = '';
  void nextTick(() => {
    if (pluginList.value) pluginList.value.scrollTop = savedScrollTop;
    document.getElementById('open-plugin-details-' + id)?.focus({ preventScroll: true });
  });
}
const visiblePackages = computed(() => filterPluginPagePackages(pagePackages.value, showExperimental.value, query.value));
const canManage = (item: HostPackage) => item.trust !== 'builtin' && !item.manifest.id.startsWith('mono.');
const actionPanelId = (item: HostPackage) => 'plugin-actions-' + item.manifest.id;

function positionActions(event: MouseEvent, item: HostPackage) {
  const trigger = event.currentTarget as HTMLButtonElement;
  const panel = document.getElementById(actionPanelId(item));
  if (!panel || panel.matches(':popover-open')) return;
  const rect = trigger.getBoundingClientRect();
  const right = Math.max(8, window.innerWidth - rect.right);
  const opensUp = window.innerHeight - rect.bottom < 220 && rect.top > window.innerHeight - rect.bottom;
  const available = opensUp ? rect.top : window.innerHeight - rect.bottom;
  panel.style.right = right + 'px';
  panel.style.top = opensUp ? 'auto' : (rect.bottom + 6) + 'px';
  panel.style.bottom = opensUp ? (window.innerHeight - rect.top + 6) + 'px' : 'auto';
  panel.style.maxHeight = Math.max(32, available - 14) + 'px';
}

function closeActionsOnSelect(event: MouseEvent) {
  if ((event.target as Element).closest('button:enabled')) (event.currentTarget as HTMLElement).hidePopover();
}

function closeActionsOnScroll(event: Event) {
  showInstalledScrolling();
  (event.currentTarget as HTMLElement).querySelector<HTMLElement>('.plugin-actions:popover-open')?.hidePopover();
}

const instances = computed(() => snapshot.value.instances);
const isOnDemand=(item:HostPackage)=>item.manifest.modules.some(module=>module.runtime==='host-js');
const instanceFor=(item:HostPackage)=>isOnDemand(item)?undefined:instances.value.find(instance=>instance.pluginId===item.manifest.id && instance.revision===item.revision);
const isLyricsRenderer = (item: HostPackage) => item.manifest.modules.some(module => module.lyricsRenderer || module.lyricsBackground);
const isNode = (item: HostPackage) => item.manifest.modules.some(module => module.runtime === 'node');
const blocksRemoval = (item: HostPackage) => !!instanceFor(item) && !(isNode(item) && instanceFor(item)?.hostOwned) && !isLyricsRenderer(item) && !hasWallpaper(item);
const backgroundFor=(item:HostPackage)=>isOnDemand(item)?undefined:instances.value.find(instance=>instance.hostOwned && instance.pluginId===item.manifest.id && instance.revision===item.revision);
const selected = shallowRef<HostPackage>();
const pendingInstallReviews: HostPackage[] = [];
watch(selected, item => {
  if (!item) {
    const next = pendingInstallReviews.shift();
    if (next) review(next);
  }
}, { flush: 'post' });

const selectedDependencies = computed(() => selected.value?.manifest.modules.flatMap(module =>
  (module.requires ?? []).map(requirement => ({ ...requirement, moduleId: module.id }))) ?? []);
const removing = shallowRef<HostPackage>();
const grants = ref<string[]>([]);
const opened = ref('');
const openedRevision = ref('');
const previewUsesHomeLifecycle = computed(() => packages.value.find(item => item.manifest.id === opened.value)?.manifest.modules.some(module => module.uiSlots?.some(declaresHomeLayout)) === true);

const previewIsCurrent = computed(() => {
  const item = packages.value.find(entry => entry.manifest.id === opened.value);
  return item?.desired === 'enabled' && item.revision === openedRevision.value;
});

const previewClosures = new Map<string, Promise<void>>();

const wallpaper = shallowRef<HostPackage>();
const wallpaperMonitors = shallowRef<Array<{ index: number; name: string | null; width: number; height: number }>>([]);
const wallpaperMonitor = ref(0);
const hasWallpaper = (item: HostPackage) => item.manifest.modules.some(module => module.desktopWallpaper);
async function wallpaperAction(item: HostPackage, action: 'list' | 'open' | 'close') {
  return pluginManagementCall(ctx, 'wallpaper', { pluginId: item.manifest.id, revision: item.revision, action, monitor: wallpaperMonitor.value });
}
async function selectWallpaper(item: HostPackage) {
  await act(async () => {
    wallpaperMonitors.value = await wallpaperAction(item, 'list') as typeof wallpaperMonitors.value;
    wallpaperMonitor.value = 0;
    wallpaper.value = item;
  }, '无法读取壁纸显示器');
}
async function openWallpaper() {
  const item = wallpaper.value;
  if (!item) return;
  await act(async () => { await wallpaperAction(item, 'open'); wallpaper.value = undefined; }, '无法开启歌词壁纸');
}
const page = ref<InstanceType<typeof PluginPackagePage>>();
const acting = ref(false);
const busy = computed(() => acting.value || (!snapshot.value.loaded && snapshot.value.loading));
const permissionLabels: Record<string,string> = {
  [pageReplacementPermission]:'替换清单声明的页面或组件',
  [legacyPageReplacementPermission]:'替换「全部歌曲」页面',
  'runtime.ui.execute':'在主界面运行宿主已审查的插件代码（与宿主相同权限）',
  'audio.process':'处理正在播放的音频',
  'desktop.wallpaper.open':'在桌面图标后显示歌词壁纸',
  'runtime.node.memory.1g':'允许插件及其子进程合计使用最多 1 GiB 内存',
  'runtime.node.memory.2g':'允许插件及其子进程合计使用最多 2 GiB 内存',
  'runtime.node.memory.4g':'允许插件及其子进程合计使用最多 4 GiB 内存',
  'runtime.node.memory.8g':'允许插件及其子进程合计使用最多 8 GiB 内存',
  'runtime.node.execute':'在这台电脑运行插件代码',
  'runtime.page.loopback':'连接插件声明的本机服务',
  'runtime.host-js.execute':'在 Mono 宿主中运行 JavaScript 插件',
  'library.read':'读取本地曲库歌曲信息',
  'library.directories.remove':'移除曲库目录，并清理对应的收藏、歌单歌曲和播放队列（不删除文件）',
  'library.tracks.delete':'永久删除本地歌曲及其专属歌词、封面，并清理曲库记录',
  'playback.read':'读取播放状态与队列',
  'playback.control':'控制播放、暂停、进度和音量',
  'playback.queue.write':'修改播放队列并切换歌曲',
  'settings.shared.read':'读取其他插件公开管理的设置',
  'settings.shared.write':'修改其他插件公开管理的设置',
  'notifications.show':'发送 Mono 通知',
  'services.call':'调用已声明依赖的通用插件服务（全部公开方法）',
  'services.subscribe':'订阅已声明依赖的通用插件服务事件',
  'subprocess.spawn':'启动和领取此插件的本地子进程',
  'subprocess.control':'写入、终止和释放此插件的子进程',
  'subprocess.read':'读取此插件的子进程状态和输出',
  'subprocess.resolve':'查找本地可执行程序',
  'storage.read':'读取此插件保存的数据',
  'storage.write':'保存和删除此插件的数据',
  'config.read':'读取此插件的设置',
  'config.write':'修改此插件的设置',
  'source.use':'使用已授权的音源服务',
  'source.media.read':'读取音源提供的媒体数据',
  'source.cover.read':'读取音源提供的封面图片',
  'tasks.read':'查看此插件的任务执行记录',
  'tasks.write':'保存此插件的任务执行记录',
};
const { notify } = useNotifications();
const activeWindowShell = inject(activeWindowShellKey, undefined);
let disposed = false;
const refresh = () => state.refresh();
async function start(item:HostPackage){await act(async()=>{try { await startBackground(ctx, item);notify('插件已启动。','success'); } finally { await refresh(); }}, '启动插件失败');}
async function act(action: () => Promise<void>, failureMessage?: string) {
  if (busy.value) return;
  acting.value = true;
  try { await action(); }
  catch (error) { notify( `${failureMessage ?? '操作失败'}：${getErrorMessage(error)}`, 'error'); }
  finally { acting.value = false; }
}
async function install() {
  await act(async () => {
    const path = (await selectFiles({multiple:false,filters:[{name:'Mono 插件包',extensions:['mono-plugin']}]}))?.[0];
    if (typeof path !== 'string') return;
    await completeInstall(await installHostPackage(ctx, path));
  }, '安装插件包失败');
}
async function completeInstall({ pluginId, revision }: { pluginId: string; revision: string }) {
  const installed = (await listHostPackages(ctx)).find(item =>
    item.manifest.id === pluginId && item.revision === revision);
  if (disposed) return;
  if (!installed) throw new Error('无法读取已安装插件的权限');
  if (installed.desired !== 'enabled') {
    if (selected.value) {
      if (!pendingInstallReviews.some(item => item.manifest.id === pluginId && item.revision === revision))
        pendingInstallReviews.push(installed);
    } else review(installed);
  }
  await refresh();
}
function review(item: HostPackage) {
  removing.value = undefined;
  selected.value = item;
  grants.value = [...item.grants];
}
async function uninstall() {
  const item = removing.value;
  if (!item) return;
  await act(async () => {
    if (isLyricsRenderer(item)) await closeLyricsPageSession(item.manifest.id);
    const result = await uninstallHostPackage(ctx, item);
    removing.value = undefined;
    selected.value = undefined;
    await refresh();
    notify(result.cleanupPending ? '插件已卸载，部分程序缓存未能清理。' : '插件已卸载，用户数据已保留。','success');
  });
}
async function disable(item: HostPackage) {
  await act(async () => {
    if (isLyricsRenderer(item)) await closeLyricsPageSession(item.manifest.id);
    await disableWithWindowShell(item, activeWindowShell, () => disableHostPackage(ctx, item));
    if (selected.value?.manifest.id === item.manifest.id) selected.value = undefined;
    await refresh();
  });
}
const canToggle = (item: HostPackage) => canManage(item) && !busy.value && (item.desired === 'enabled'
  ? (!blocksRemoval(item) || ownsWindowShell(item, activeWindowShell)) : !instanceFor(item));
function toggle(item: HostPackage) {
  if (!canToggle(item)) return;
  if (item.desired === 'enabled') void disable(item);
  else review(item);
}
async function authorize() {
  const item = selected.value;
  if (!item) return;
  await act(async () => {
    try {
      const requestedGrants = [...grants.value];
      if (requestedGrants.includes(pageReplacementPermission) || requestedGrants.includes(legacyPageReplacementPermission)) {
        const addresses = new Set(item.manifest.modules.filter(module => module.runtime === 'isolated-web')
          .flatMap(module => (module.uiSlots ?? []).map(spec => authorizedReplacementAddress(spec, requestedGrants))).filter(Boolean));
        if (addresses.size) {
          const other = (await listHostPackages(ctx)).find(value => value.manifest.id !== item.manifest.id
            && value.desired === 'enabled' && value.dataVersion === value.manifest.dataVersion
            && value.manifest.modules.some(module => module.runtime === 'isolated-web'
              && module.uiSlots?.some(spec => addresses.has(authorizedReplacementAddress(spec, value.grants)))));
          if (other) throw new Error('请先停用正在替换同一页面或组件的插件：' + other.manifest.name);
        }
      }
      await authorizeHostPackage(ctx, item, requestedGrants);
      selected.value = undefined;
    } finally { await refresh(); }
  });
}
function openPackage(item: HostPackage) {
  if (previewClosures.has(item.manifest.id)) {
    throw { code: 'CONFLICT', message: 'Mono 还在关闭上次的插件预览，请稍后再打开。' };
  }

  detailId.value = '';
  savedScrollTop = pluginList.value?.scrollTop ?? 0;
  openedRevision.value = item.revision;
  opened.value = item.manifest.id;
  void nextTick(() => { if (manager.value) manager.value.scrollTop = 0; });
}
async function openRequestedPackage(request: OpenPackageRequest) {
  if (disposed) throw { code: 'SERVICE_UNAVAILABLE' };
  if (!snapshot.value.loaded) await state.refresh();
  if (disposed) throw { code: 'SERVICE_UNAVAILABLE' };
  const item = resolvePackagePreview(packages.value, request);
  if (busy.value) throw { code: 'CONFLICT' };
  if (opened.value === item.manifest.id && openedRevision.value === item.revision) return;
  if (opened.value) await closePage();
  const current = packages.value.find(entry => entry.manifest.id === item.manifest.id);
  if (disposed || current?.revision !== item.revision || current.desired !== 'enabled' || busy.value) throw { code: 'CONFLICT' };
  openPackage(item);
}

const detachPreview = getPluginManagerPreview(ctx)?.attach(openRequestedPackage);
onScopeDispose(() => detachPreview?.());

const cardPageService = createPluginManagerPageService({
  available: () => !disposed,
  open: () => {},
  openPackage: openRequestedPackage,
});
async function invokePreviewService(item: HostPackage, pageId: string) {
  try {
    await cardPageService.methods.openPackage.invoke({ pageId }, {
      pluginId: item.manifest.id, title: item.manifest.name, revision: item.revision,
    }, () => !disposed);
  } catch (error) { notify(getErrorMessage(error), 'error'); }
}
function openLegacyDetailsPage(item: HostPackage) {
  const page = standalonePluginPage(item.manifest);
  if (page) void invokePreviewService(item, page.id);
}

async function runRegisteredAction(item: HostPackage, invoke: () => Promise<void>) {
  try {
    const closing = previewClosures.get(item.manifest.id);
    if (closing) await waitForPreviewClose(closing);
    await invoke();
  } catch (error) { notify(getErrorMessage(error), 'error'); }
}

function closePreview(id: string, preview: InstanceType<typeof PluginPackagePage>, keepPreview: boolean) {
  const existing = previewClosures.get(id);
  if (existing) return existing;
  const cleanup = preview.close(keepPreview).finally(() => {
    if (previewClosures.get(id) === cleanup) previewClosures.delete(id);
  });
  previewClosures.set(id, cleanup);
  return cleanup;
}
async function closePage() {
  const id = opened.value, preview = page.value, scrollTop = savedScrollTop;
  const cleanup = preview && id ? closePreview(id, preview, false) : undefined;
  // Navigation should never wait on a native cleanup acknowledgment.
  opened.value = '';
  openedRevision.value = '';

  await nextTick();
  if (pluginList.value && !opened.value) pluginList.value.scrollTop = scrollTop;
  if (cleanup) void cleanup.then(() => refresh()).catch(error => {
    if (!disposed) notify('关闭插件预览失败：' + getErrorMessage(error), 'error');
  });
}
watch(previewIsCurrent, current => {
  if (!current && opened.value) {
    void closePage();
    notify('插件已停用或版本已变更，请重新打开新版本。', 'info');
  }
});
const hasPage = (item: HostPackage) => hasStandalonePluginPage(item.manifest);
const hasSidebarPage = (item: HostPackage) => standalonePluginPage(item.manifest)?.uiSlots?.some(
  slot => slot.slot === 'mono.navigation-menu' && slot.kind === 'list' && slot.view === 'page',
) === true;
const hasManagerSettings = (item: HostPackage) => Object.keys(pluginManagerFields(item.manifest.configSchema)).length > 0;
onScopeDispose(() => { disposed=true; });
</script>

<template>
  <section ref="manager" class="plugin-host-manager content-page" :class="{ 'list-view': !opened && !detail, 'detail-view': !!detail || tabDetailOpen, 'package-view': !!opened }">
    <header v-if="!opened && !detail && !tabDetailOpen">
      <h1>{{ settingsText('ui.plugins') }}</h1>
      <button v-if="selectedTab === 'installed'" class="install-button" type="button" :disabled="busy || !!opened" @click="install"><Plus :size="16" aria-hidden="true" />{{ settingsText('ui.install.package') }}</button>
    </header>
    <template v-if="opened">
      <PluginBackBar :label="settingsText('ui.plugins.detail.back')" @back="closePage" />
      <div class="package-page-scroll">
        <PluginPackagePage :key="opened + ':' + openedRevision" ref="page" :plugin-id="opened" :expected-revision="openedRevision"
          :require-presentation="!previewUsesHomeLifecycle" :load-timeout-ms="12000" class="package-content" />
      </div>
    </template>
    <PluginDetails v-else-if="detail" :key="detail.manifest.id + ':' + detail.revision + ':' + detailTab"
      :item="detail" :initial-tab="detailTab" :permission-labels="permissionLabels"
      :toggleable="canManage(detail)" :toggle-disabled="!canToggle(detail)"
      :can-open-page="canManage(detail) && hasPage(detail) && !hasSidebarPage(detail)"
      :open-page-disabled="busy || detail.desired !== 'enabled' || detail.dataVersion !== detail.manifest.dataVersion"
      @open-page="openLegacyDetailsPage(detail)" @toggle="toggle(detail)" @back="closeDetails" @saved="notify(settingsText('ui.plugins.settings.saved'), 'success')" />
    <template v-else>
      <div v-show="!tabDetailOpen" class="plugin-list-toolbar">
        <nav class="plugin-tabs" role="tablist" :aria-label="settingsText('ui.plugins')" @keydown="tabKeydown">
          <PluginPageTab id="installed" label-key="ui.plugins.installed" :active-tab="selectedTab" :select-tab="selectTab" />
          <SlotOutlet name="plugins.tabs" :slot-props="{ activeTab: selectedTab, selectTab }" />
        </nav>
        <button class="toolbar-icon" type="button" :disabled="busy || tabRefreshing" :aria-busy="tabRefreshing"
          :aria-label="refreshLabel" :title="refreshLabel" @click="refreshActiveTab">
          <RefreshCw :size="16" :class="{ 'refresh-spinning': tabRefreshing }" aria-hidden="true" />
        </button>
        <button v-if="selectedTab === 'installed'" class="plugin-experimental-filter" type="button" :aria-pressed="showExperimental"
          @click="showExperimental = !showExperimental; if (pluginList) pluginList.scrollTop = 0">
          {{ settingsText('ui.plugins.show.experimental') }}
        </button>
        <label v-if="tabSearchKey" class="plugin-search">
          <Search :size="16" aria-hidden="true" />
          <input v-model="toolbarQuery" type="search" :placeholder="settingsText(tabSearchKey)" :aria-label="settingsText(tabSearchKey)" />
        </label>
      </div>
      <div v-show="selectedTab === 'installed'" id="plugins-panel-installed" ref="pluginList" class="plugin-list-scroll transient-scrollbar"
        :class="{ 'is-scrolling': installedScrolling }"
        role="tabpanel" tabindex="0" aria-labelledby="plugins-tab-installed" @scroll.passive="closeActionsOnScroll">
        <p v-if="snapshot.error" role="alert">{{ getErrorMessage(snapshot.error) }}</p>
        <p v-else-if="!snapshot.loaded || (!pagePackages.length && snapshot.loading)" role="status">{{ settingsText('loading.plugins') }}</p>
        <p v-else-if="!pagePackages.length">{{ settingsText('ui.no.external.plugins.installed.install.a.mono.plugin.package.built.in.plugins.are.listed.under.preferences.plugins') }}</p>
        <p v-else-if="!visiblePackages.length" role="status">{{ settingsText(!query.trim() && !showExperimental ? 'ui.plugins.experimental.hidden' : 'ui.plugins.no.results') }}</p>
        <div v-if="visiblePackages.length" class="plugin-grid">
          <article v-for="item in visiblePackages" :key="item.manifest.id" class="plugin-card">
            <button :id="'open-plugin-details-' + item.manifest.id" class="plugin-card-open" type="button"
              :aria-label="item.manifest.experimental === true ? item.manifest.name + ': ' + settingsText('ui.plugins.experimental') : item.manifest.name"
              :title="item.manifest.name" @click="openDetails(item)">
              <span class="plugin-card-heading">
                <PluginCardIcon :manifest="item.manifest" />
                <span class="plugin-card-ident">
                  <strong>{{ item.manifest.name }}</strong>
                  <small v-if="item.manifest.author?.trim()" class="plugin-card-author" :title="item.manifest.author.trim()">{{ item.manifest.author.trim() }}</small>
                </span>
                <span v-if="item.manifest.experimental === true" class="plugin-experimental-badge">{{ settingsText('ui.plugins.experimental') }}</span>
              </span>
              <span class="plugin-card-meta" :title="[item.manifest.description?.trim(), item.manifest.id + ' · ' + item.manifest.version].filter(Boolean).join('\n')">
                {{ item.manifest.description?.trim() || (item.manifest.id + ' · ' + item.manifest.version) }}
              </span>
            </button>
            <div class="plugin-card-state">
              <span>v{{ item.manifest.version }}<template
                v-if="canManage(item) && isNode(item) && item.desired === 'enabled' && backgroundFor(item)?.state !== 'running'">
                · {{ backgroundFor(item)?.state === 'failed' ? '启动失败' : backgroundFor(item)?.state === 'starting' || backgroundFor(item)?.state === 'waiting' ? '正在启动' : '未运行' }}
              </template></span>
              <template v-if="canManage(item)">
                <div class="plugin-card-controls">
                  <PluginEnableSwitch :name="item.manifest.name" :enabled="item.desired === 'enabled'"
                    :disabled="!canToggle(item)" @toggle="toggle(item)" />
                  <button class="toolbar-icon card-more" type="button"
                    :disabled="busy" :popovertarget="actionPanelId(item)" :title="settingsText('ui.plugins.more')"
                    :aria-label="settingsText('ui.plugins.more') + ': ' + item.manifest.name" @click.stop="positionActions($event, item)">
                    <Ellipsis :size="19" aria-hidden="true" />
                  </button>
                </div>
              </template>
              <template v-else>
                <SlotOutlet name="plugins.card-control" :entry-key="item.manifest.id">
                  <span>{{ settingsText('ui.built.in') }}</span>
                </SlotOutlet>
              </template>
            </div>
            <div v-if="canManage(item)" :id="actionPanelId(item)" popover class="plugin-actions mono-menu-surface"
              role="group" :aria-label="settingsText('ui.plugins.more') + ': ' + item.manifest.name" @click.stop="closeActionsOnSelect">
            <SlotOutlet name="plugins.card-actions" :entry-key="item.manifest.id"
              :slot-props="{
                revision: item.revision,
                disabled: busy || item.desired !== 'enabled' || item.dataVersion !== item.manifest.dataVersion,
                runAction: (invoke: () => Promise<void>) => runRegisteredAction(item, invoke),
              }" />
            <button v-if="hasManagerSettings(item)" :disabled="busy" @click="openDetails(item, 'settings')">{{ settingsText('ui.settings') }}</button>
            <button v-if="hasWallpaper(item)" :disabled="busy || item.desired !== 'enabled'" @click="selectWallpaper(item)">开启壁纸</button>
            <button v-if="hasWallpaper(item)" :disabled="busy" @click="act(async () => { await wallpaperAction(item, 'close'); })">关闭壁纸</button>
            <button v-if="activeHomePluginId === item.manifest.id" type="button" :disabled="busy"
              @click="restoreDefaultHome(item.manifest.id)">恢复 Mono 默认 · 主页</button>
            <template v-for="{ target, label, choice } in replacementOptions(item)" :key="choice.moduleId + ':' + choice.slotId">
              <button type="button" :disabled="busy" @click="selectReplacement(target, choice)">使用此插件 · {{ label }}</button>
              <button type="button" :disabled="busy || replacementChoices.get(target) === 'mono'" @click="selectReplacement(target, 'mono')">恢复 Mono 默认 · {{ label }}</button>
            </template>
            <button v-if="canStartBackground(item) && (!backgroundFor(item) || backgroundFor(item)?.state === 'failed')" :disabled="busy" @click="start(item)">重试启动</button>
            <button :disabled="busy || blocksRemoval(item)" @click="selected = undefined; removing = item">{{ settingsText('ui.uninstall') }}</button>
            </div>
          </article>
        </div>
      </div>
      <section v-if="selectedTab !== 'installed'" :id="'plugins-panel-' + selectedTab"
        :class="[tabDetailOpen ? 'tab-detail' : 'plugin-list-scroll transient-scrollbar', { 'is-scrolling': !tabDetailOpen && marketScrolling }]"
        @scroll.passive="showMarketScrolling"
        :role="tabDetailOpen ? undefined : 'tabpanel'" :tabindex="tabDetailOpen ? undefined : 0"
        :aria-labelledby="tabDetailOpen ? undefined : 'plugins-tab-' + selectedTab">
        <SlotOutlet name="plugins.tab" :entry-key="selectedTab" :slot-props="{ query: toolbarQuery, refreshToken: tabRefreshToken, setDetailMode: setTabDetailMode, setRefreshing: setTabRefreshing, installedVersions, completeInstall }" />
      </section>
      <Teleport v-if="wallpaper || removing" to="body">
        <BaseDialog v-if="wallpaper" title="歌词壁纸" label="歌词壁纸" close-label="关闭" @close="wallpaper = undefined">
          <form class="uninstall-form" @submit.prevent="openWallpaper">
            <label>显示器
              <select v-model="wallpaperMonitor">
                <option v-for="monitor in wallpaperMonitors" :key="monitor.index" :value="monitor.index">
                  {{ monitor.name || '显示器 ' + (monitor.index + 1) }} · {{ monitor.width }} × {{ monitor.height }}
                </option>
              </select>
            </label>
            <footer><button type="submit" :disabled="busy || !wallpaperMonitors.length">开启壁纸</button></footer>
          </form>
        </BaseDialog>
        <BaseDialog v-if="removing" :title="settingsText('ui.uninstall') + ' ' + removing.manifest.name"
          :label="settingsText('ui.confirm.uninstall')" :close-label="settingsText('ui.cancel')" :close-disabled="busy"
          width="min(480px, calc(100vw - 32px))" max-height="calc(100vh - 40px)" overflow="auto"
          @close="!busy && (removing = undefined)">
          <form class="uninstall-form" @submit.prevent="uninstall">
            <p>{{ settingsText('ui.remove.plugin.code.and.permissions.keeping.user.data.reinstallation.requires.permission.review') }}</p>
            <footer>
              <button :disabled="busy" type="button" @click="removing = undefined">{{ settingsText('ui.cancel') }}</button>
              <button :disabled="busy" type="submit">{{ settingsText('ui.confirm.uninstall') }}</button>
            </footer>
          </form>
        </BaseDialog>
      </Teleport>
    </template>
      <Teleport v-if="selected" to="body">
       <BaseDialog :title="settingsText('ui.enable') + ' ' + selected.manifest.name"
        :label="settingsText('ui.permissions.enable')" :close-label="settingsText('ui.cancel')" :close-disabled="busy"
        width="min(600px, calc(100vw - 32px))" max-height="calc(100vh - 40px)"
        grid-template-rows="auto minmax(0, 1fr)" overflow="hidden"
        @close="!busy && (selected = undefined)">
       <form class="permission-form" @submit.prevent="authorize">
        <div class="permission-scroll" tabindex="0" role="region" :aria-label="settingsText('ui.permissions.enable')">
        <p>{{ settingsText('ui.only.selected.permissions.are.granted.then.you.can.open.the.page.or.start.the.background.service') }}</p>
        <template v-if="selectedDependencies.length">
          <h3>{{ settingsText('ui.required.plugin.services') }}</h3>
          <ul><li v-for="dependency in selectedDependencies" :key="dependency.moduleId + ':' + dependency.serviceId">
            {{ dependency.serviceId }} · {{ dependency.version }} · {{ dependency.optional ? settingsText('ui.optional') : settingsText('ui.required') }}
          </li></ul>
        </template>
        <div v-if="selected.manifest.permissions.length" class="permission-actions">
          <button :disabled="busy" type="button" @click="grants = [...selected.manifest.permissions]">{{ settingsText('ui.select.all') }}</button>
          <button :disabled="busy" type="button" @click="grants = []">{{ settingsText('ui.clear.all') }}</button>
          <span>已选 {{ grants.length }} / {{ selected.manifest.permissions.length }} 项</span>
        </div>
        <label v-for="permission in selected.manifest.permissions" :key="permission">
          <input v-model="grants" type="checkbox" :value="permission" :disabled="busy" />{{ permission.startsWith('subprocess.') && permissionLabels[permission] ? settingsText('permission.' + permission) : permissionLabels[permission] ?? permission }}
        </label>
        <p v-if="!selected.manifest.permissions.length">{{ settingsText('ui.this.plugin.declares.no.additional.permissions') }}</p>
        </div>
        <footer>
          <button :disabled="busy" type="button" @click="selected = undefined">{{ settingsText('ui.cancel') }}</button>
          <button :disabled="busy" type="submit">{{ settingsText('ui.save.permissions.enable') }}</button>
        </footer>
       </form>
       </BaseDialog>
      </Teleport>
  </section>
</template>

<style scoped>
.plugin-host-manager {
  height: 100%; overflow: auto; padding-block: 24px; display: flex; flex-direction: column; gap: 16px;
}
.plugin-host-manager.package-view { overflow: hidden; gap: 18px; }
/* Clip cards at the list viewport, without placing a solid overlay over the workspace background. */
.plugin-host-manager.list-view,
.plugin-host-manager.detail-view { overflow: hidden; padding-block-end: 0; }
.plugin-list-scroll {
  flex: 1 1 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  margin-inline: calc(0px - var(--content-page-inline-padding, 0px));
  padding-inline: var(--content-page-inline-padding, 0px);
  padding-block-end: 24px;
}
.tab-detail { min-height: 0; flex: 1 1 0; display: flex; flex-direction: column; }
.plugin-list-scroll.is-scrolling { scrollbar-color: var(--smw-scrollbar-thumb) transparent; }
.plugin-list-scroll::-webkit-scrollbar-track { background: transparent; }
.plugin-list-scroll::-webkit-scrollbar-button { display: none; }
.plugin-list-scroll.is-scrolling::-webkit-scrollbar-thumb { background: linear-gradient(var(--smw-scrollbar-thumb), var(--smw-scrollbar-thumb)) padding-box; }
.plugin-list-scroll:focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: -2px; }
header, .plugin-list-toolbar { flex: none; display: flex; align-items: center; gap: 10px; }
header h1 { flex: 1; margin: 0; }
h1 { font: var(--smw-font-page-title); }
h2, h3, .plugin-card-heading strong { font: var(--smw-font-section-title); }
.plugin-list-toolbar { flex-wrap: wrap; }
.refresh-spinning { animation: plugin-refresh-spin .9s linear infinite; }
@keyframes plugin-refresh-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) {
  .refresh-spinning { animation: none; }
}
.plugin-tabs { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; flex: 1 1 auto; min-width: 0; }
.plugin-host-manager .plugin-tabs :deep(.plugin-page-tab) {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 10px; border: 0;
  border-radius: 6px; color: var(--smw-text-secondary); background: transparent; cursor: pointer;
}
.plugin-host-manager .plugin-tabs :deep(.plugin-page-tab:is(:hover, [aria-selected='true'])) {
  background: var(--smw-bg-selected); color: var(--smw-text-primary);
}
.plugin-host-manager .plugin-tabs :deep(.plugin-page-tab:focus-visible) {
  outline: 2px solid var(--smw-button-primary); outline-offset: -2px;
}
.plugin-host-manager button.plugin-experimental-filter { min-height: 34px; white-space: nowrap; cursor: pointer; }
.plugin-host-manager button.plugin-experimental-filter[aria-pressed='true'] {
  border-color: var(--smw-button-primary); background: var(--smw-bg-selected);
}
.plugin-experimental-badge {
  flex: none; align-self: start; margin-inline-start: auto; padding: 3px 6px; border-radius: 5px;
  background: color-mix(in srgb, #c68a39 19%, var(--smw-bg-panel)); color: var(--smw-text-primary);
  font: var(--smw-font-caption); white-space: nowrap;
}
.plugin-search {
  display: flex; align-items: center; gap: 8px; width: min(240px, 100%); min-height: 34px;
  padding: 0 10px; margin: 0; border: 1px solid var(--smw-border); border-radius: 6px;
  color: var(--smw-text-secondary); background: var(--smw-bg-panel);
}
.plugin-search input {
  min-width: 0; width: 100%; margin: 0; border: 0; color: var(--smw-text-primary); background: transparent;
  font: var(--smw-font-control);
}
.plugin-search:focus-within { outline: 2px solid var(--smw-button-primary); outline-offset: 1px; }
.plugin-search input:focus,
.plugin-search input:focus-visible { outline: none; box-shadow: none; }
.plugin-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.plugin-host-manager { container-type: inline-size; }
@container (max-width: 790px) { .plugin-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (max-width: 510px) { .plugin-grid { grid-template-columns: minmax(0, 1fr); } }
.plugin-card {
  min-width: 0; padding: 14px; border: 1px solid var(--smw-border-soft, var(--smw-border)); border-radius: 9px;
  background: color-mix(in srgb, var(--smw-bg-panel) 56%, transparent);
}
.plugin-card:hover { border-color: var(--smw-border); }
.plugin-host-manager .plugin-card-open:not(.plugin-switch) {
  display: grid; gap: 11px; width: 100%; min-width: 0; margin: 0 0 5px; padding: 0 0 8px;
  border: 0; background: transparent; color: inherit; text-align: start; cursor: pointer;
}
.plugin-host-manager .plugin-card-open:not(.plugin-switch):is(:hover, :focus-visible) {
  background: var(--smw-bg-hover);
}
.plugin-card-heading, .plugin-card-state { display: flex; align-items: center; gap: 10px; min-width: 0; }
.plugin-card-ident { display: grid; flex: 1; min-width: 0; gap: 2px; }
.plugin-card-heading strong, .plugin-card-author, .plugin-card-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plugin-card-author { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.plugin-card-meta { color: var(--smw-text-secondary); font: var(--smw-font-caption); }
.plugin-card-state {
  justify-content: space-between; min-height: 29px; border-top: 1px solid var(--smw-border-soft, var(--smw-border));
  padding-top: 8px; color: var(--smw-text-secondary); font: var(--smw-font-caption);
}
.plugin-host-manager .toolbar-icon { display: inline-grid; flex: 0 0 32px; width: 32px; height: 32px; place-items: center; padding: 0; }
.plugin-card-controls { display: flex; flex: none; align-items: center; gap: 8px; }
.plugin-host-manager .card-more { flex-basis: 28px; width: 28px; height: 26px; }
.install-button { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; white-space: nowrap; }
.plugin-actions {
  position: fixed; inset: auto; margin: 0; width: max-content; min-width: 126px;
  max-width: calc(100vw - 16px); overflow: auto;
}
.plugin-actions:popover-open { display: grid; gap: 2px; }
form { padding: 16px; border: 1px solid var(--border-color, #8884); border-radius: 8px; }
.permission-form, .uninstall-form { border: 0; }
.permission-form { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-height: 0; padding: 0; }
.permission-scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px; }
.permission-form footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--smw-border); }
.uninstall-form footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
p { font: var(--smw-font-caption); opacity: .75; margin: 6px 0; }
button:not(.plugin-switch, .plugin-actions button) {
  padding: 6px 12px;
  border: 1px solid var(--smw-border);
  border-radius: 6px;
  font: var(--smw-font-control);
  color: var(--smw-text-primary);
  background: var(--smw-bg-panel);
}
button:not(.plugin-switch, .plugin-actions button):enabled:hover { background: var(--smw-bg-selected); }
button:not(.plugin-actions button):focus-visible { outline: 2px solid var(--smw-text-primary); outline-offset: 2px; }
select { font: var(--smw-font-control); }
button:not(.plugin-actions button):disabled { opacity: .45; }
.permission-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:12px 0; }
.permission-actions span { font: var(--smw-font-body); opacity:.75; }
label { display: block; margin: 12px 0; }
input { margin-right: 8px; }
.package-page-scroll {
  display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; min-width: 0;
  overflow: auto;
}
.package-content { flex: 1; min-height: 300px; }
</style>
