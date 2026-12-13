<script setup lang="ts">
import { useNotifications } from '../../notifications/composables/useNotifications';
import { hasStandalonePluginPage } from '../utils/pluginPages';
import { pluginManagementCall } from '../../../plugin-host/management/call';
import { usePluginContext } from '../../remote-client/vue';
import type {} from '../../base-dialog/index';
const ctx = usePluginContext();
const BaseDialog = ctx['mono.base.dialog'].component;
import { settingsText } from '../../ui-language/settingsText';
import { getErrorMessage } from '../../../utils/error';
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { useFileSelection } from '../../storage-files/vue';
const { selectFiles } = useFileSelection();
import { authorizeHostPackage, disableHostPackage, installHostPackage, listHostPackages, uninstallHostPackage, type HostPackage } from '../../../plugin-host/package-management/packages';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import PluginConfigPanel from '../../../components/plugins/PluginConfigPanel.vue';
import { closeLyricsPageSession } from '../../../plugin-host/pages/lyricsSession';
import {startBackground,canStartBackground} from '../../../plugin-host/runtime-management/background';
import { getPluginManagerState } from '../services/state';

const state = getPluginManagerState(ctx);
const snapshot = shallowRef(state.getSnapshot());
onScopeDispose(state.subscribe(() => { snapshot.value = state.getSnapshot(); }));
const packages = computed(() => snapshot.value.packages);
const externalPackages = computed(() => packages.value.filter(item => item.trust !== 'builtin'));
const instances = computed(() => snapshot.value.instances);
const isOnDemand=(item:HostPackage)=>item.manifest.modules.some(module=>module.runtime==='host-js');
const instanceFor=(item:HostPackage)=>isOnDemand(item)?undefined:instances.value.find(instance=>instance.pluginId===item.manifest.id && instance.revision===item.revision);
const isLyricsRenderer = (item: HostPackage) => item.manifest.modules.some(module => module.lyricsRenderer || module.lyricsBackground);
const isNode = (item: HostPackage) => item.manifest.modules.some(module => module.runtime === 'node');
const blocksRemoval = (item: HostPackage) => !!instanceFor(item) && !(isNode(item) && instanceFor(item)?.hostOwned) && !isLyricsRenderer(item) && !hasWallpaper(item);
const backgroundFor=(item:HostPackage)=>isOnDemand(item)?undefined:instances.value.find(instance=>instance.hostOwned && instance.pluginId===item.manifest.id && instance.revision===item.revision);
const selected = shallowRef<HostPackage>();
const selectedDependencies = computed(() => selected.value?.manifest.modules.flatMap(module =>
  (module.requires ?? []).map(requirement => ({ ...requirement, moduleId: module.id }))) ?? []);
const removing = shallowRef<HostPackage>();
const configuring = shallowRef<HostPackage>();
const grants = ref<string[]>([]);
const opened = ref('');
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
  'playback.read':'读取播放状态与队列',
  'playback.control':'控制播放、暂停、进度和音量',
  'playback.queue.write':'修改播放队列并切换歌曲',
  'settings.shared.read':'读取其他插件公开管理的设置',
  'settings.shared.write':'修改其他插件公开管理的设置',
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
    const { pluginId, revision } = await installHostPackage(ctx, path);
    const installed = (await listHostPackages(ctx)).find(item =>
      item.manifest.id === pluginId && item.revision === revision);
    if (disposed) return;
    if (!installed) throw new Error('无法读取已安装插件的权限');
    if (installed.desired !== 'enabled') review(installed);
    await refresh();
  }, '安装插件包失败');
}
function review(item: HostPackage) {
  configuring.value = undefined;
  removing.value = undefined;
  selected.value = item;
  grants.value = [...item.grants];
}
function configure(item:HostPackage) {
  selected.value = undefined; removing.value = undefined; configuring.value = item;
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
    await disableHostPackage(ctx, item);
    if (selected.value?.manifest.id === item.manifest.id) selected.value = undefined;
    await refresh();
  });
}
async function authorize() {
  const item = selected.value;
  if (!item) return;
  await act(async () => {
    try {
      await authorizeHostPackage(ctx, item,[...grants.value]);
      selected.value = undefined;
    } finally { await refresh(); }
  });
}
async function closePage() {
  await act(async () => {
    await page.value?.close();
    opened.value = '';
    await refresh();
  });
}
const hasPage = (item: HostPackage) => hasStandalonePluginPage(item.manifest);
onScopeDispose(() => { disposed=true; });
</script>

<template>
  <section class="plugin-host-manager content-page">
    <header>
      <h1>{{ settingsText('ui.plugins') }}</h1>
      <button :disabled="busy || !!opened" @click="install">{{ settingsText('ui.install.package') }}</button>
      <button :disabled="busy" @click="act(refresh)">{{ settingsText('ui.refresh') }}</button>
    </header>
    <template v-if="opened">
      <button :disabled="busy" @click="closePage">{{ settingsText('ui.close.plugin.page') }}</button>
      <PluginPackagePage :key="opened" ref="page" :plugin-id="opened" class="package-content" />
    </template>
    <template v-else>
      <p v-if="snapshot.error" role="alert">{{ getErrorMessage(snapshot.error) }}</p>
      <p v-else-if="!snapshot.loaded || (!externalPackages.length && snapshot.loading)" role="status">{{ settingsText('loading.plugins') }}</p>
      <p v-else-if="!externalPackages.length">{{ settingsText('ui.no.external.plugins.installed.install.a.mono.plugin.package.built.in.plugins.are.listed.under.preferences.plugins') }}</p>
      <article v-for="item in externalPackages" :key="item.manifest.id">
        <div><strong>{{ item.manifest.name }}</strong><p>{{ item.manifest.id }} · {{ item.manifest.version }}</p></div>
        <template v-if="!item.manifest.id.startsWith('mono.')">
          <button
            class="plugin-switch"
            type="button"
            role="switch"
            :aria-label="item.manifest.name"
            :aria-checked="item.desired === 'enabled'"
            :title="settingsText(item.desired === 'enabled' ? 'ui.disable' : 'ui.enable')"
            :disabled="busy || (item.desired === 'enabled' ? blocksRemoval(item) : !!instanceFor(item))"
            @click="item.desired === 'enabled' ? disable(item) : review(item)"
          />
          <button v-if="item.manifest.configSchema" :disabled="busy" @click="configure(item)">{{ settingsText('ui.settings') }}</button>
          <button v-if="hasWallpaper(item)" :disabled="busy || item.desired !== 'enabled'" @click="selectWallpaper(item)">开启壁纸</button>
          <button v-if="hasWallpaper(item)" :disabled="busy" @click="act(async () => { await wallpaperAction(item, 'close'); })">关闭壁纸</button>
          <button v-if="hasPage(item) && !hasWallpaper(item)" :disabled="busy || item.desired !== 'enabled' || item.dataVersion !== item.manifest.dataVersion" @click="opened = item.manifest.id">{{ settingsText('ui.open.page') }}</button>
          <button v-if="canStartBackground(item) && (!backgroundFor(item) || backgroundFor(item)?.state === 'failed')" :disabled="busy" @click="start(item)">重试启动</button>
          <span v-if="isNode(item) && item.desired === 'enabled' && backgroundFor(item)?.state !== 'running'">{{ backgroundFor(item)?.state === 'failed' ? '启动失败' : backgroundFor(item)?.state === 'starting' || backgroundFor(item)?.state === 'waiting' ? '正在启动' : backgroundFor(item)?.state === 'stopping' ? '正在停止' : '未运行' }}</span>
          <button :disabled="busy || blocksRemoval(item)" @click="selected = undefined; configuring = undefined; removing = item">{{ settingsText('ui.uninstall') }}</button>
        </template>
        <span v-else>{{ settingsText('ui.built.in') }}</span>
      </article>
      <Teleport to="body">
        <BaseDialog v-if="configuring" :key="configuring.manifest.id + configuring.revision"
          :title="configuring.manifest.name + ' · ' + settingsText('plugin.config.title')"
          :label="settingsText('plugin.config.title')" :close-label="settingsText('plugin.config.close')"
          width="min(600px, calc(100vw - 32px))" max-height="calc(100vh - 40px)" overflow="auto"
          @close="configuring = undefined">
          <PluginConfigPanel class="standalone-config" :item="configuring" @close="configuring = undefined"
            @saved="notify('插件设置已保存。','success')" />
        </BaseDialog>
      </Teleport>
      <Teleport to="body">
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
      <Teleport to="body">
       <BaseDialog v-if="selected" :title="settingsText('ui.enable') + ' ' + selected.manifest.name"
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
    </template>
  </section>
</template>

<style scoped>
.plugin-host-manager { height: 100%; overflow: auto; padding-block: 24px; display: flex; flex-direction: column; gap: 16px; }
header, article { display: flex; align-items: center; gap: 12px; }
header h1, article > div { flex: 1; }
h1 { font: var(--smw-font-page-title); } h2, h3, article strong { font: var(--smw-font-section-title); }
article, form { padding: 16px; border: 1px solid var(--border-color, #8884); border-radius: 8px; }
.permission-form, .uninstall-form { border: 0; }
.permission-form { display: grid; grid-template-rows: minmax(0, 1fr) auto; min-height: 0; padding: 0; }
.permission-scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px; }
.permission-form footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--smw-border); }
.uninstall-form footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
p { font: var(--smw-font-caption); opacity: .75; margin: 6px 0; }
button:not(.plugin-switch) {
  padding: 6px 12px;
  border: 1px solid var(--smw-border);
  border-radius: 6px;
  font: var(--smw-font-control);
  color: var(--smw-text-primary);
  background: var(--smw-bg-panel);
}
button:not(.plugin-switch):enabled:hover { background: var(--smw-bg-selected); }
button:focus-visible { outline: 2px solid var(--smw-text-primary); outline-offset: 2px; }
select { font: var(--smw-font-control); }
button:disabled { opacity: .45; }
.plugin-switch {
  flex: 0 0 36px;
  height: 20px;
  padding: 2px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-selected);
  cursor: pointer;
}
.plugin-switch::before {
  content: '';
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--smw-text-secondary);
}
.plugin-switch[aria-checked='true'] {
  background: var(--smw-button-primary);
  border-color: var(--smw-button-primary);
}
.plugin-switch[aria-checked='true']::before {
  transform: translateX(16px);
  background: var(--smw-button-primary-text, #fff);
}
.plugin-switch:disabled { cursor: default; }
.permission-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:12px 0; }
.permission-actions span { font: var(--smw-font-body); opacity:.75; }
label { display: block; margin: 12px 0; }
input { margin-right: 8px; }
.package-content { flex: 1; min-height: 300px; }
</style>
