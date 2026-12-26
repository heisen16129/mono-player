# 前端插件代码迁移与拆分清单

扫描基线：2026-11-28 21:32（America/Los_Angeles）。
状态：第一批整体迁移已完成（76/76），拆分已验收（12/16），另 4 项 CSS 已实现待桌面验收，待确认清理已完成（4/4）。本文件持续记录后续操作。

## 范围与数量

| 类别 | 文件数 | 已完成数 |
|---|---:|---:|
| 整体迁移 M | 76 | 76 |
| 拆分 S | 16 | 12 |
| 待确认清理 U（不计迁移） | 4 | 4 |

合计 92 个迁移相关源文件（88 个 TS、4 个 CSS），按原文件去重；拆分后的产物数量不等于源文件数量。范围是上次扫描的插件目录外独立 JS/TS/CSS，不含 Vue 内嵌脚本与样式、第三方插件、宿主运行基础目录。44 个公共/宿主/应用装配文件不计入本次迁移。

## 执行规则

1. 后续执行前先读取本文件，按任务编号推进；每完成一项，在对应复选框勾选，并在执行记录中填写实际目标路径和验证结果。
2. 目标插件是职责归属，不代表必须放进入口 index.ts。逻辑分别进入插件的 composables、services/platform、models/types、utils 或组件目录。
3. 每项开始前重新核对当前文件和引用。下表目标为审计建议；若现有插件职责或依赖不支持直接迁移，应先修订该项的目标和原因，不机械移动。
4. 跨插件使用的业务能力由所属插件提供公开接口；只移动文件不新增业务回调经 App 转发，也不引入循环依赖。
5. 同步更新静态导入、动态导入、组件引用、导出、必要的 manifest 依赖和构建脚本。删除迁移产生的旧文件与旧转导出，不留兼容入口。
6. 通用工具、宿主安全边界、全局主题变量、跨组件布局及响应式规则按真实职责保留公共层。组件私有样式进入对应 Vue 的 style scoped；确需插件级全局样式时由插件加载。
7. 迁移保持现有行为；拆分只调整职责，不顺带修改无关功能。无引用项先核对动态加载，再决定删除。
8. 一项只有在引用已更新、旧路径已清理、相关行为检查和类型检查通过后才能勾选。每批完成运行 npm run build，记录仍存在的告警。

## 推荐执行顺序

1. 迁移独立类型、工具和单插件 composable，先消除公共目录里的私有依赖。
2. 按插件迁移桌面歌词、歌曲信息、下载、搜索、播放和渲染器辅助代码。
3. 拆分集中 store、配置与混合类型；应用层仅保留必要的服务接入。
4. 拆分样式，验证普通页面、歌词页和响应式布局。
5. 核对无引用文件并执行全量构建及桌面行为回归。

## 整体迁移清单（76 项）

- [x] **M001** `src/composables/useAppLayoutVariant.ts` → **mono.content**。 实际去向：`src/mono-web/src/plugins/content/composables/useAppLayoutVariant.ts`。
- [x] **M002** `src/composables/useAppShellState.ts` → **mono.content**。 实际去向：`src/mono-web/src/plugins/content/composables/useAppShellState.ts`。
- [x] **M003** `src/composables/useAudioCacheSettings.ts` → **mono.settings-playback-ui**。 实际去向：`src/mono-web/src/plugins/settings-playback-ui/composables/useAudioCacheSettings.ts`。
- [x] **M004** `src/composables/useAudioOutputDevices.ts` → **mono.volume-control**。 实际去向：`src/mono-web/src/plugins/volume-control/composables/useAudioOutputDevices.ts`。
- [x] **M005** `src/composables/useDesktopLyricsAppearance.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/composables/useDesktopLyricsAppearance.ts`。
- [x] **M006** `src/composables/useDesktopLyricsCurrentLine.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/composables/useDesktopLyricsCurrentLine.ts`。
- [x] **M007** `src/composables/useDesktopLyricsLoader.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/composables/useDesktopLyricsLoader.ts`。
- [x] **M008** `src/composables/useDesktopLyricsRuntimeState.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/composables/useDesktopLyricsRuntimeState.ts`。
- [x] **M009** `src/composables/useDesktopLyricsWindowPosition.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/composables/useDesktopLyricsWindowPosition.ts`。
- [x] **M010** `src/composables/useDownloadManagerItems.ts` → **mono.downloads-ui**。 实际去向：`src/mono-web/src/plugins/downloads-ui/composables/useDownloadManagerItems.ts`。
- [x] **M011** `src/composables/useDownloadState.ts` → **mono.download-actions-ui**。 实际去向：`src/mono-web/src/plugins/download-service/composables/useDownloadState.ts`。
- [x] **M012** `src/composables/useFolderCoverUrls.ts` → **mono.folder-cover**。 实际去向：`src/mono-web/src/plugins/folder-cover/composables/useFolderCoverUrls.ts`。
- [x] **M013** `src/composables/useLibraryNavigation.ts` → **mono.navigation**。 实际去向：`src/mono-web/src/plugins/navigation/composables/useLibraryNavigation.ts`。
- [x] **M014** `src/composables/useLibraryPanelResize.ts` → **mono.content**。 实际去向：`src/mono-web/src/plugins/content/composables/useLibraryPanelResize.ts`。
- [x] **M015** `src/composables/useLibrarySearch.ts` → **mono.library**。 实际去向：`src/mono-web/src/plugins/library/composables/useLibrarySearch.ts`。
- [x] **M016** `src/composables/useLibraryStatistics.ts` → **mono.library**。 实际去向：`src/mono-web/src/plugins/library/composables/useLibraryStatistics.ts`。
- [x] **M017** `src/composables/useLyricsAppearance.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/composables/useLyricsAppearance.ts`。
- [x] **M018** `src/composables/useLyricsBackgroundMediaSelection.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/composables/useLyricsBackgroundMediaSelection.ts`。
- [x] **M019** `src/composables/useLyricsColors.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/composables/useLyricsColors.ts`。
- [x] **M020** `src/composables/useLyricsCover.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsCover.ts`。
- [x] **M021** `src/composables/useLyricsHighlight.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/composables/useLyricsHighlight.ts`。
- [x] **M022** `src/composables/useLyricsMetadataState.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsMetadataState.ts`。
- [x] **M023** `src/composables/useLyricsRendererRuntime.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsRendererRuntime.ts`。
- [x] **M024** `src/composables/useLyricsScroll.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/composables/useLyricsScroll.ts`。
- [x] **M025** `src/composables/useLyricsSubtitleTracks.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsSubtitleTracks.ts`。
- [x] **M026** `src/composables/useLyricsTrackLoader.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsTrackLoader.ts`。
- [x] **M027** `src/composables/useLyricsViewLabels.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsViewLabels.ts`。
- [x] **M028** `src/composables/useLyricsViewStyle.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsViewStyle.ts`。
- [x] **M029** `src/composables/useLyricsViewVisibility.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsViewVisibility.ts`。
- [x] **M030** `src/composables/useLyricsWindowTransparency.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useLyricsWindowTransparency.ts`。
- [x] **M031** `src/composables/useNotifications.ts` → **mono.notifications**。 实际去向：`src/mono-web/src/plugins/notifications/composables/useNotifications.ts`。
- [x] **M032** `src/composables/useOnlineSearch.ts` → **mono.discover-ui / mono.online-search**。 实际去向：`src/mono-web/src/plugins/discover-ui/composables/useOnlineSearch.ts`。
- [x] **M033** `src/composables/usePluginSearchTableTracks.ts` → **mono.discover-ui / mono.online-search**。 实际去向：`src/mono-web/src/plugins/discover-ui/composables/usePluginSearchTableTracks.ts`。
- [x] **M034** `src/composables/useSearchHistory.ts` → **mono.discover-ui / mono.online-search**。 实际去向：`src/mono-web/src/plugins/discover-ui/online-search/composables/useSearchHistory.ts`。
- [x] **M035** `src/composables/useTrackCoverService.ts` → **mono.track-cover（公开服务访问）**。 实际去向：`src/mono-web/src/plugins/track-cover/composables/useTrackCoverService.ts`。
- [x] **M036** `src/composables/useTrackMetadataAudioInfo.ts` → **mono.track-metadata.dialog**。 实际去向：`src/mono-web/src/plugins/track-metadata/composables/useTrackMetadataAudioInfo.ts`。
- [x] **M037** `src/composables/useTrackMetadataCoverPreview.ts` → **mono.track-metadata.dialog**。 实际去向：`src/mono-web/src/plugins/track-metadata/composables/useTrackMetadataCoverPreview.ts`。
- [x] **M038** `src/composables/useTrackMetadataDisplayLabels.ts` → **mono.track-metadata.dialog**。 实际去向：`src/mono-web/src/plugins/track-metadata/composables/useTrackMetadataDisplayLabels.ts`。
- [x] **M039** `src/composables/useTrackMetadataForm.ts` → **mono.track-metadata.dialog**。 实际去向：`src/mono-web/src/plugins/track-metadata/composables/useTrackMetadataForm.ts`。
- [x] **M040** `src/composables/useWallpaperEngineBackground.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/composables/useWallpaperEngineBackground.ts`。
- [x] **M041** `src/composables/useWorkspaceCollectionDisplay.ts` → **mono.workspace-view**。 实际去向：`src/mono-web/src/plugins/workspace-view/composables/useWorkspaceCollectionDisplay.ts`。
- [x] **M042** `src/i18n.ts` → **mono.ui-language（公开语言运行时）**。 实际去向：`src/mono-web/src/plugins/ui-language/i18n.ts`。
- [x] **M043** `src/lyrics-renderers/registry.ts` → **mono.lyrics-renderers**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/registry.ts`。
- [x] **M044** `src/services/desktopLyrics.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/services/desktopLyrics.ts`。
- [x] **M045** `src/services/desktopLyricsAppearance.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/services/desktopLyricsAppearance.ts`。
- [x] **M046** `src/services/desktopLyricsOptions.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/services/desktopLyricsOptions.ts`。
- [x] **M047** `src/services/desktopPresentation.ts` → **mono.desktop-lyrics**。 实际去向：`src/mono-web/src/plugins/desktop-lyrics/services/desktopPresentation.ts`。
- [x] **M048** `src/services/equalizer.ts` → **mono.audio-effects**。 实际去向：`src/mono-web/src/plugins/audio-effects/services/equalizer.ts`。
- [x] **M049** `src/services/libraryScan.ts` → **mono.library（扫描服务流程）**。 实际去向：`src/mono-web/src/plugins/library/services/libraryScan.ts`。
- [x] **M050** `src/services/sourceSearch.ts` → **mono.sources（公开搜索辅助）**。 实际去向：`src/mono-web/src/plugins/sources/services/sourceSearch.ts`。
- [x] **M051** `src/services/systemFonts.ts` → **mono.settings-lyrics-ui（系统字体适配）**。 实际去向：`src/mono-web/src/plugins/settings-lyrics-ui/services/systemFonts.ts`。
- [x] **M052** `src/services/themes.ts` → **mono.theme-ui（删除外围转导出并更新引用）**。 实际去向：`src/mono-web/contracts/src/ui-theme.ts`。
- [x] **M053** `src/stores/player/favoriteActions.ts` → **mono.favorite**。 实际去向：`src/mono-web/src/plugins/favorite-service/store/favoriteActions.ts`。
- [x] **M054** `src/stores/player/pathNormalizers.ts` → **mono.library**。 实际去向：`src/mono-web/src/plugins/library/store/pathNormalizers.ts`。
- [x] **M055** `src/stores/player/playbackState.ts` → **mono.playback**。 实际去向：`src/mono-web/src/plugins/playback/store/playbackState.ts`。
- [x] **M056** `src/stores/player/playlistActions.ts` → **mono.playlist-manager**。 实际去向：`src/mono-web/src/plugins/playlist/service/store/playlistActions.ts`。
- [x] **M057** `src/stores/player/recentPlayed.ts` → **mono.library**。 实际去向：`src/mono-web/src/plugins/library/store/recentPlayed.ts`。
- [x] **M058** `src/stores/player/scanPlayback.ts` → **mono.playback**。 实际去向：`src/mono-web/src/plugins/playback/store/scanPlayback.ts`。
- [x] **M059** `src/stores/player/settingsNormalizers.ts` → **mono.lyrics-renderers（背景配置归一化）**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/store/settingsNormalizers.ts`。
- [x] **M060** `src/stores/player/theme.ts` → **mono.theme-ui**。 实际去向：`src/mono-web/src/plugins/theme-ui/store/theme.ts`。
- [x] **M061** `src/stores/player/themeNormalizers.ts` → **mono.theme-ui**。 实际去向：`src/mono-web/src/plugins/theme-ui/store/themeNormalizers.ts`。
- [x] **M062** `src/types/artists.ts` → **mono.artists-ui**。 实际去向：`src/mono-web/src/plugins/artists-ui/types/artists.ts`。
- [x] **M063** `src/types/discoverMusicPage.ts` → **mono.discover-ui / mono.online-search**。 实际去向：`src/mono-web/src/plugins/discover-ui/types/discoverMusicPage.ts`。
- [x] **M064** `src/types/downloadManager.ts` → **mono.downloads-ui**。 实际去向：`src/mono-web/src/plugins/downloads-ui/types/downloadManager.ts`。
- [x] **M065** `src/types/favorite.ts` → **mono.favorite**。 实际去向：`src/mono-web/src/plugins/favorite-service/types/favorite.ts`。
- [x] **M066** `src/types/lyricsRenderer.ts` → **mono.lyrics-renderers（公开类型）**。 实际去向：`src/mono-web/src/plugins/lyrics-renderers/types/lyricsRenderer.ts`。
- [x] **M067** `src/types/lyricsView.ts` → **mono.lyrics-page-ui**。 实际去向：`src/mono-web/src/plugins/lyrics-page-ui/types/lyricsView.ts`。
- [x] **M068** `src/types/onlineSearch.ts` → **mono.discover-ui / mono.online-search**。 实际去向：`src/mono-web/src/plugins/discover-ui/types/onlineSearch.ts`。
- [x] **M069** `src/types/playerDock.ts` → **mono.playback-bar**。 实际去向：`src/mono-web/src/plugins/playback-bar/types/playerDock.ts`。
- [x] **M070** `src/types/trackMetadataDialog.ts` → **mono.track-metadata.dialog**。 实际去向：`src/mono-web/src/plugins/track-metadata/types/trackMetadataDialog.ts`。
- [x] **M071** `src/types/workspace.ts` → **mono.workspace-view**。 实际去向：`src/mono-web/src/plugins/workspace-view/types/workspace.ts`。
- [x] **M072** `src/utils/downloadedTrack.ts` → **mono.downloads-ui**。 实际去向：`src/mono-web/src/plugins/downloads-ui/utils/downloadedTrack.ts`。
- [x] **M073** `src/utils/favoriteIdentity.ts` → **mono.favorite**。 实际去向：`src/mono-web/src/plugins/favorite-service/utils/favoriteIdentity.ts`。
- [x] **M074** `src/utils/playback.ts` → **mono.playback（公开播放辅助）**。 实际去向：`src/mono-web/src/plugins/playback/utils/playback.ts`。
- [x] **M075** `src/utils/pluginPages.ts` → **mono.plugin-manager-ui**。 实际去向：`src/mono-web/src/plugins/plugin-manager-ui/utils/pluginPages.ts`。
- [x] **M076** `src/utils/shortcuts.ts` → **mono.shortcuts**。 实际去向：`src/mono-web/src/plugins/shortcuts/utils/shortcuts.ts`。

每个 M 项的验收：原导出行为保持；全部引用指向新位置或所属插件公开接口；旧路径无残留；相关行为和类型检查通过。

## 拆分清单（16 项）

### S001 · `src/services/pluginSearch.ts`

- [x] **拆分完成并验收**：音源、歌词、封面搜索混合；按导出拆到 mono.sources、mono.lyrics-search、mono.cover-search。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：实际去向：`sources/services/musicSearch.ts`、`sources/types/search.ts`、`lyrics-search/services/search.ts`、`lyrics-search/types/search.ts`、`cover-search/services/search.ts`（均在 src/plugins 下）；删除 src/services/pluginSearch.ts。

### S002 · `src/services/wallpaperEngine.ts`

- [x] **拆分完成并验收**：Wallpaper Engine 的项目选择类型与场景运行类型混合；分别归背景设置和歌词背景运行。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：实际去向：`src/mono-web/src/plugins/settings-interface-ui/types/wallpaperEngine.ts`、`services/wallpaperProjectSettings.ts`（同插件下）和 `src/mono-web/src/plugins/lyrics-page-ui/types/wallpaperEngine.ts`；删除旧服务文件。

### S003 · `src/stores/player.ts`

- [x] **拆分完成并验收**：曲库、播放、收藏、歌单、扫描、主题及设置装配混合；业务归插件，应用服务接入可保留。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：已抽出 library/store/operations.ts（启动预览、加载、扫描、取消、目录更新）及 library/store/projection.ts（曲库状态投影）。src/stores/player.ts 保留服务接入、共享状态组合及启动设置/主题装配，收藏、歌单、播放与设置业务仍由各插件模块提供。

### S004 · `src/stores/player/constants.ts`

- [x] **拆分完成并验收**：歌词背景、快捷键、全局设置默认值混合；按配置所有者拆分。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：每项默认配置已按功能进入所属插件 store/defaults.ts；字体大小/歌词背景常量归 lyrics-renderers，快捷键常量归 shortcuts。src/stores/player/constants.ts 只组合各插件默认值，旧常量导入已更新。

### S005 · `src/stores/player/normalizers.ts`

- [x] **拆分完成并验收**：曲库路径与主题类型判断混合转导出；拆回 library、theme-ui 并清理失效导出。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：library/state.ts 直接导入 library/store/pathNormalizers.ts；主题判断已在 theme-ui/store/themeNormalizers.ts；删除集中转导出文件。

### S006 · `src/stores/player/settingsActions.ts`

- [x] **拆分完成并验收**：退出行为、定时关闭、歌词、播放栏、下载等设置写入混合；按功能归属拆分。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：设置操作已分别进入 lyrics-renderers、playback-bar、window-controls-ui、sleep-timer、download-service、playback、discover-ui、track-table、track-metadata、cover-editor、track-info、shortcuts 的 store/settingsActions.ts。原文件只装配各插件方法，没有业务实现。

### S007 · `src/styles/app-layout.css`

- [ ] **拆分完成并验收**：歌词进出、播放栏联动、跨组件主题覆盖混合；插件私有规则迁回，跨组件主题规则保留全局。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 实现状态：已完成代码拆分，待实际桌面验收；目标：`src/mono-web/src/plugins/lyrics-page-ui/styles/app-layout.css`。其余全局规则仍保留原公共文件。
- 样式由 src/styles.css 的应用样式装配入口加载所属插件样式，以保持现有全局样式可用性；没有新增兼容入口。

### S008 · `src/styles/base.css`

- [ ] **拆分完成并验收**：全局重置/滚动条和 mono-window 布局混合；仅布局私有部分归 ui-layout。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 实现状态：已完成代码拆分，待实际桌面验收；目标：`src/mono-web/src/plugins/ui-layout/styles/base.css`、`src/mono-web/src/plugins/favorites-ui/styles/base.css`。其余全局规则仍保留原公共文件。
- 样式由 src/styles.css 的应用样式装配入口加载所属插件样式，以保持现有全局样式可用性；没有新增兼容入口。

### S009 · `src/styles/player-dock.css`

- [ ] **拆分完成并验收**：播放栏外观和音质/速度/音量弹层样式混合；按 playback-bar、playback、playback-speed、volume-control 拆分。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 实现状态：已完成代码拆分，待实际桌面验收；目标：`src/mono-web/src/plugins/playback-bar/styles/player-dock.css`。其余全局规则仍保留原公共文件。
- 样式由 src/styles.css 的应用样式装配入口加载所属插件样式，以保持现有全局样式可用性；没有新增兼容入口。

### S010 · `src/styles/responsive.css`

- [ ] **拆分完成并验收**：多插件私有响应式规则与全局尺寸变量混合；全局布局规则不应机械搬迁。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 实现状态：已完成代码拆分，待实际桌面验收；目标：`src/mono-web/src/plugins/playback-bar/styles/responsive.css`、`src/mono-web/src/plugins/lyrics-renderers/styles/responsive.css`、`src/mono-web/src/plugins/navigation/styles/responsive.css`、`src/mono-web/src/plugins/account-bar/styles/responsive.css`、`src/mono-web/src/plugins/workspace-view/styles/responsive.css`、`src/mono-web/src/plugins/lyrics-page-ui/styles/responsive.css`。其余全局规则仍保留原公共文件。
- 样式由 src/styles.css 的应用样式装配入口加载所属插件样式，以保持现有全局样式可用性；没有新增兼容入口。

### S011 · `src/types/appContextMenus.ts`

- [x] **拆分完成并验收**：歌曲和歌单菜单模型/展示参数分属 track-context-menu、playlist-context-menu；共享宿主契约引用保留。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：菜单模型和组件参数分别进入 track-context-menu/types/menu.ts、playlist-context-menu/types/menu.ts；src/types/appContextMenus.ts 仅保留宿主通用契约别名。

### S012 · `src/types/appDialogs.ts`

- [x] **拆分完成并验收**：扫描、封面编辑、歌曲信息和宿主弹窗契约混合；逐项归属，不整份搬动。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：删除无消费者的 AppDialogsProps、ScanFolderSelection 旧聚合模型；src/types/appDialogs.ts 只保留宿主公共弹窗服务契约别名。扫描已使用 src/mono-web/contracts/src/scan-dialog 的契约，未重复创建类型。

### S013 · `src/types/appPageOutlet.ts`

- [x] **拆分完成并验收**：content 页面参数与 discover-ui 搜索事件混合。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：页面容器参数进入 content/types/pageOutlet.ts，搜索事件进入 discover-ui/types/pageEvents.ts；删除旧文件。

### S014 · `src/types/library.ts`

- [x] **拆分完成并验收**：公共曲库契约转导出、本地文件夹类型与旧栏事件类型混合。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：LocalFolderItem 进入 local-folders/types/folder.ts；删除无消费者的 LibraryPanelEmits、LibraryPanelListeners；公共 LibraryArtist/LibraryStatistics 契约别名保留 src/types/library.ts。

### S015 · `src/types/music.ts`

- [x] **拆分完成并验收**：歌曲契约、语言、快捷键、背景、播放设置混合；公共领域契约可保留。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：Locale/AppLocale 进入 ui-language/types/locale.ts；快捷键进入 shortcuts/types/shortcuts.ts；歌词背景进入 lyrics-renderers/types/background.ts；播放设置类型进入 playback/types/settings.ts。src/types/music.ts 保留公共契约及 PlayerSettings 组合结构，未转导出迁出的类型；静态和内嵌 import 类型引用已更新。

### S016 · `src/types/sidebar.ts`

- [x] **拆分完成并验收**：主导航、收藏、创建歌单及歌单列表类型混合。
- 执行时登记每个导出/样式块的去向；公共部分列明保留原因。
- 验收：消费者分别使用其所有者的接口；无旧业务转发/兼容转导出；无循环依赖；旧文件删除或仅剩明确的公共职责。

- 本批结果：类型分别进入 navigation、navigation-menu、playlists-ui、favorites-ui 的 types/sidebar.ts；删除旧 src/types/sidebar.ts。

## 待确认清理（不计入 92 项）

- [x] **U001** `src/composables/useAppPageOutletMode.ts`：未找到静态引用；核对动态加载、脚本和公开入口后，记录保留或删除的依据。
- [x] **U002** `src/composables/useApplicationGatewayEvent.ts`：未找到静态引用；核对动态加载、脚本和公开入口后，记录保留或删除的依据。
- [x] **U003** `src/composables/useOnlineQualityRefresh.ts`：未找到静态引用；核对动态加载、脚本和公开入口后，记录保留或删除的依据。
- [x] **U004** `src/services/playerBackend.ts`：未找到静态引用；核对动态加载、脚本和公开入口后，记录保留或删除的依据。

## 每批验证清单

- [ ] 已更新本批任务编号与实际目标路径。
- [ ] 已检查旧路径、转导出和动态加载引用。
- [ ] 已核对插件依赖和生命周期清理。
- [ ] 类型检查通过。
- [ ] 相关行为回归通过（按改动涉及的播放、频谱、歌词、菜单、扫描、下载或设置选取）。
- [ ] npm run build 通过，记录告警。
- [ ] 涉及 UI/CSS 的项目已验证实际界面，未实测时明确注明且不标记整体完成。

## 执行记录

| 日期 | 任务编号 | 实际目标路径/保留部分 | 验证结果 | 未完成事项 |
|---|---|---|---|---|
| 2026-11-28 | M001–M076 | 各项实际路径见上；M052 删除转导出，直接使用契约 | 类型检查、前端构建、播放/频谱、表格/进度、菜单/下载/搜索/全屏自动化检查通过 | S001–S016、U001–U004 未执行；桌面交互未实测 |


### 第一批验证说明

- 76 个原文件路径已移除，引用已更新；未创建兼容转导出。
- `npm run build` 通过；现有桌面歌词模块混合导入与大包体告警仍存在。
- 自动化验证：播放与频谱、表格选中/播放顺序/右键请求、进度拖动、歌词搜索/偏移/跳转、事件共享与清理、下载菜单及搜索关联操作均通过。
- 本批只迁移文件位置及引用，不改变页面布局；未验证实际桌面显示，整个改造仍未完成。

### 第二批执行记录

- 完成：S001、S002、S005、S011–S014、S016；所有目标路径如各项记录。
- U001–U004：核对 src/scripts/packages 的引用及加载入口后删除，未保留旧文件。
- 验证：类型检查、npm run build、菜单/下载/搜索关联/全屏、播放/频谱、表格/进度/歌词操作自动化检查全部通过。原有模块混合导入和大包体告警保留。
- 未完成：S003、S004、S006–S010、S015。尚未修改 CSS，桌面界面未实测。

### 第三批执行记录

- 完成 S006、S015；去向见对应任务。
- 类型检查、npm run build 与设置行为检查通过。设置行为覆盖退出、定时、下载、缓存、搜索记录、列表开关、右键开关、快捷键、背景预览不保存及歌词颜色重复写入抑制。
- 未完成 S003、S004、S007–S010，共 6 项；CSS 和桌面界面尚未验证。之前批次的未完成列表是历史记录，以顶部统计及各项勾选为准。

### 第四批执行记录

- S003、S004 已完成自动化验收；S007–S010 代码已拆分，但依清单规则未勾选整体完成。
- CSS：105 个规则块的选择器、媒体条件及声明逐项保留；提取为 10 个插件样式文件。该检查不等同于浏览器级联或视觉验收。
- 类型检查、npm run build、设置行为、曲库投影/加载/目录更新/扫描完成/初始队列/清理和播放频谱检查通过。现有混合导入和大包体告警保留。
- 剩余验收：普通窗口、歌词页、播放栏弹层、背景主题、窄屏响应式的实际桌面表现；未声称已完成。

### 第五批验收记录

- 对 S007–S010 补充检查：125 组选择器/媒体条件组合的同选择器声明顺序与拆分前一致；10 个插件样式文件全部加载一次，导入路径无缺失。验证脚本：`.tmp/check-css-split-order.mjs`；结果：`.tmp/css-verification-result.txt`。
- 该检查验证声明、相同选择器规则顺序及导入完整性，不证明不同选择器之间的级联或实际布局完全等价。
- 已尝试读取运行中的播放器进行界面验收，窗口工具在 15 秒后超时并重置，未获得可验证的窗口画面；未声称完成桌面视觉验收，S007–S010 保持未勾选。
- 剩余实际验收：普通页面、歌词进出/预加载、播放栏及音质/速度/音量弹层、背景主题和窄屏响应式。

## 当前剩余验收矩阵

代码迁移与拆分已实现；以下只记录尚未完成的实际界面检查。不得把构建或 CSS 规则比较当作视觉验收。

| 任务 | 实际操作 | 通过条件 | 当前结果 |
|---|---|---|---|
| S007 | 打开、收起歌词页，再切换歌曲 | 进出动画、预加载隐藏、背景主题和栏位联动正常 | 待实测 |
| S008 | 普通窗口、最大化窗口之间切换 | 应用填满窗口，内容区和播放栏无溢出、错位 | 待实测 |
| S009 | 打开音质、速度、音量弹层；切换歌词页 | 弹层玻璃背景、文字和播放栏封面背景正常 | 待实测 |
| S010 | 验证 1100px、820px 附近的视口 | 导航、歌词、播放栏在断点两侧无遮挡、错位 | 待实测 |

验收限制：窗口读取工具连续超时，未取得当前运行界面。需恢复窗口访问后继续上述操作；没有要求重做已经通过的代码检查。

### 第六批：继续迁移剩余插件样式

- 修正之前“只剩视觉验收”的描述：当时公共 app-layout.css、player-dock.css 和 responsive.css 仍含插件专属规则，本批继续处理。
- 已删除 src/styles/app-layout.css 和 src/styles/player-dock.css，没有保留转导入文件。
- 复合选择器按所属插件拆开；歌词页、页面背景覆盖、导航/歌单/曲库栏、表格标题及播放栏规则分别迁回所有者。
- 音质、速度、音量弹层分别进入 playback、playback-speed、volume-control/styles/lyrics-popover.css；保持 :is 的选择器优先级。
- responsive.css 剩余 :root 尺寸变量、mono-window 网格、inline-options 通用控件规则。
- 新增目标文件如下（由 src/styles.css 的应用装配入口加载）：

- `src/mono-web/src/plugins/lyrics-page-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/navigation/styles/theme-layout.css`
- `src/mono-web/src/plugins/library-panel/styles/theme-layout.css`
- `src/mono-web/src/plugins/artist-panel/styles/theme-layout.css`
- `src/mono-web/src/plugins/workspace-view/styles/theme-layout.css`
- `src/mono-web/src/plugins/discover-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/artists-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/ui-settings/styles/theme-layout.css`
- `src/mono-web/src/plugins/plugin-manager-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/downloads-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/theme-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/library-home-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/track-table/styles/theme-layout.css`
- `src/mono-web/src/plugins/playback-bar/styles/theme-layout.css`
- `src/mono-web/src/plugins/ui-layout/styles/theme-layout.css`
- `src/mono-web/src/plugins/navigation-menu/styles/theme-layout.css`
- `src/mono-web/src/plugins/playlists-ui/styles/theme-layout.css`
- `src/mono-web/src/plugins/playback/styles/lyrics-popover.css`
- `src/mono-web/src/plugins/playback-speed/styles/lyrics-popover.css`
- `src/mono-web/src/plugins/volume-control/styles/lyrics-popover.css`
- `src/mono-web/src/plugins/navigation/styles/responsive-layout.css`
- `src/mono-web/src/plugins/library-panel/styles/responsive-layout.css`
- `src/mono-web/src/plugins/theme-ui/styles/responsive-layout.css`
- `src/mono-web/src/plugins/downloads-ui/styles/responsive-layout.css`
- `src/mono-web/src/plugins/lyrics-renderers/styles/responsive-layout.css`
- `src/mono-web/src/plugins/playback-bar/styles/responsive-layout.css`

- 验证：47 组选择器/媒体条件组合的声明和同选择器规则顺序保持；导入路径完整且唯一；类型及 npm run build 通过。旧有混合导入及大包体告警仍在。
- 实际桌面视觉验收仍未完成，S007–S010 保持待验收；第五批脚本只适用于其时基线，本批使用 .tmp/check-remaining-css.mjs。

### 补充迁移：主题变量与托盘窗口样式

- src/styles/theme-tokens.css → src/mono-web/src/plugins/theme-ui/styles/theme-tokens.css。
- src/styles/tray-menu.css → src/mono-web/src/plugin-host/tray/styles/tray-menu.css。
- 两个文件原样迁移，src/styles.css 在原加载顺序更新导入；保持全局生效，不使用 scoped，不保留旧路径或兼容入口。

### 托盘样式归属修正

- 按用户指定，tray-menu.css 最终归入 `src/mono-web/src/plugins/tray-menu/styles/tray-menu.css`，不再放入托盘宿主目录。
- `src/styles.css` 在原加载位置引用托盘插件样式，保留 html/body/#app 的全局作用域；文件内容原样保留，旧宿主路径已移除。

### 插件样式加载与清理归属修正

- 删除 src/styles.css 中全部插件 CSS 的 @import；应用仅加载 styles/base.css 和 styles/responsive.css。
- 25 个所有者插件在自身 apply 中注册 ?inline 样式；主题变量、托盘窗口、桌面歌词与壁纸透明规则均由各自插件提供，保持全局作用域。
- 通用加载机制位于 src/mono-web/src/plugin-host/ui/styles.ts：显式顺序独立于插件启动先后，ctx.effect 清理时只移除当前插件注册的 style 节点；不通过静态 CSS import 冒充插件卸载。
- 两份文档规则新增为 desktop-lyrics/styles/document.css、lyrics-page-ui/styles/document.css。
- 验证：类型检查与 npm run build 通过；.tmp/check-plugin-style-lifecycle.mjs 覆盖乱序启用、卸载隔离、重载、无 DOM 环境、应用入口无插件导入。桌面视觉验收仍待完成。
- 早期记录中“由 src/styles.css 统一装配插件样式”的描述是历史实现，已由本批替换。

### 公共样式合并

- 按原有先 base、后 responsive 的顺序，将两份公共样式直接合入 src/styles.css。
- 删除 src/styles/base.css、src/styles/responsive.css 及其 @import；插件样式仍由插件独立注册和清理。

### 补充：utils 业务辅助归属

- onlineTrack、queueSource → playback/utils；trackRuntimeMetadata、trackUpdate、歌曲身份 → track-info/utils；trackLyrics → lyrics-parser/utils，作为多个歌词来源可用的公共歌词整理能力。
- trackKey 已拆为 utils/hash.ts、sources/utils/trackKey.ts、download-service/utils/trackKey.ts 和 track-info/utils/identity.ts；旧文件删除。
- artwork 已拆为 platform/images.ts、track-cover/utils/source.ts 和 track-cover/utils/palette.ts；旧文件删除。
- format.ts 只保留通用时长格式化；元数据日期、采样率、文件大小格式化归 track-metadata/utils/format.ts。
- windowDrag → plugin-host/ui/windowDrag.ts；禁止拖动区域改用 data-window-no-drag 标记及通用交互元素，宿主不枚举插件类名。
- 全部引用更新，无兼容转导出。类型、构建、播放频谱、表格/进度/歌词操作检查通过；实际桌面拖动交互尚未实测。

### 补充：services 职责归属

- `src/services/artworkResources.ts` → `src/mono-web/src/plugins/track-cover/services/artworkResources.ts`。
- `src/services/backgroundMedia.ts` → `src/mono-web/src/platform/backgroundMedia.ts`。
- `src/services/builtinPluginHost.ts` → `src/mono-web/src/plugin-host/loader/builtinHost.ts`。
- `src/services/builtinProfile.ts` → `src/mono-web/src/plugin-host/boot/profileAccess.ts`。
- `src/services/mainWindow.ts` → `src/mono-web/src/platform/mainWindow.ts`。
- `src/services/pluginHostBackground.ts` → `src/mono-web/src/plugin-host/runtime-management/background.ts`。
- `src/services/pluginHostConfig.ts` → `src/mono-web/src/plugin-host/config/access.ts`。
- `src/services/pluginHostPackages.ts` → `src/mono-web/src/plugin-host/package-management/packages.ts`。
- `src/services/pluginManagement.ts` → `src/mono-web/src/plugin-host/management/call.ts`。
- `src/services/pluginPageHost.ts` → `src/mono-web/src/plugin-host/pages/host.ts`。
- `src/services/pluginRuntimeEntries.ts` → `src/mono-web/src/plugin-host/runtime-management/entries.ts`。
- `src/services/startup.ts` → `src/mono-web/src/bootstrap/diagnostics.ts`。
- `src/services/startupCovers.ts` → `src/mono-web/src/plugins/track-cover/services/startupCovers.ts`。

- 歌词专属 startLyricsSettings/startLyricsPreview 拆入 src/mono-web/src/plugins/lyrics-renderers/services/pages.ts；宿主 pages/host.ts 只保留通用页面生命周期及配置通知。
- backgroundMedia 经核对只适配后端资源接口与释放句柄，不含背景选择策略，因此整体归 platform；主题/歌词配置选择仍由原插件负责。
- src/services 的原文件全部移除，未创建兼容转导出；原有调用者资源身份与清理逻辑保持。
- 类型检查、npm run build、菜单/搜索/下载/全屏及清理、曲库扫描、播放频谱自动化检查通过。实际桌面界面验收仍未完成。
