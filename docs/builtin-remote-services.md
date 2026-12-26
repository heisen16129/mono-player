# Mono 内置 Remote 服务接口手册

当前源码共声明 **25 个 Remote 服务、175 个方法、28 个事件**。本手册逐项列出 Remote 契约。各节链接到对应 JSON，完整类型、嵌套结构、取值范围和返回约束以该契约为准。

## 通用 Remote 扩展贡献

服务可以为已有公开方法声明可选的 `contributions`，不注册第二份业务方法，也不需要 Host 理解具体协议。每项由命名空间 `extension`、在该服务/扩展中唯一的 `id`、已有 `method` 和不透明 JSON 对象 `metadata` 组成。例如：

```json
{
  "serviceId": "mono.playback-host-service",
  "version": "1.0.0",
  "contributions": [
    {
      "extension": "org.mono.mcp",
      "id": "tool.pause",
      "method": "pause",
      "metadata": {
        "kind": "tool",
        "name": "pause",
        "description": "暂停播放"
      }
    }
  ]
}
```

示例省略了必须存在的 `methods` 及其 input/output Schema。Host 验证方法存在、标识唯一、JSON 结构与体积上限，并使用已有 Remote 权限检查和服务依赖过滤目录；扩展元数据自身不能授权或执行方法。Host 不校验 MCP tool/resource 的专属规则，也不生成 MCP 名称与 URI。

消费端使用已有 `services.catalog`，传入 `{ extension: "org.mono.mcp", after: null }`；返回 `{ items, nextCursor }`，每项包含 `extension`、`id`、`serviceId`、`version`、`provider`、`method`、`metadata`、`inputSchema` 和 `outputSchema`。`nextCursor` 非 null 时原样传回 `after`，直至结束。其他插件可以使用自己的命名空间，同样受到方法授权和依赖检查。真正调用仍走 `services.call`，并携带 `expectedProvider` 防止目录中的旧提供方身份被替换。

MCP 1.0.3 读取 `org.mono.mcp` 贡献，在插件内部验证元数据，生成 `serviceId__name` 工具名以及 `mono-mcp://serviceId/path` 资源 URI。原有 MCP 工具和资源对客户端保持不变；旧 Host 的专用 `mcp` 字段和旧目录返回格式不再保留，更新 Host 与该插件包需同步进行。

快捷键使用通用扩展 `mono.shortcuts`。方法贡献的 `id`、`method`、`metadata` 由 `mono.shortcut-desktop-service` 解释为动作。Client 本地动作经 `mono.plugin-actions-host-service.registerMethodContribution()` 注册，Host 只校验身份、生命周期、方法与参数 schema，Desktop 保存并分派绑定。


## 如何调用和订阅

在消费插件的清单中声明服务依赖，按方法和事件申请宿主要求的权限。插件激活时通过 `ctx.remote.$mount` 选择要使用的方法和事件。调用参数使用对象传递，无参方法传 `{}`。方法表中 `?` 表示字段可省略。

以曲库为例，在收到曲库变化通知时重新读取统计。该事件载荷为 `null`，统计结果由 `statistics` 返回。

```ts
const library = await ctx.remote.$mount({
  namespace: 'mono.library-host-service',
  methods: ['statistics'],
  events: ['changed'],
})

async function refreshStatistics() {
  const statistics = await library.statistics({
    directories: musicDirectories,
    query: '',
    unknownArtist: '未知艺术家',
  })
  renderStatistics(statistics)
}

const subscription = await library.$subscribe('changed', refreshStatistics)
ctx.effect(() => () => subscription.close())
await refreshStatistics()
```

各事件使用同一订阅方式。把事件名加入挂载时的 `events`，再调用 `await remote.$subscribe('事件名', listener)`。回调收到事件载荷。对于 `null` 通知，按事件表读取最新快照。订阅返回的 `close()` 用于解除订阅，`done` 可用于观察订阅结束或异常。

业务插件使用自己的上下文建立订阅。同一个前端运行环境内，插件内部通过 `ctx.emit` 发布的事件由 `ctx.on` 监听。下文的 28 项是跨运行边界的 Remote 事件，使用 `$subscribe`。

`ctx.remote` 的客户端方法和传输细节见 [Remote 客户端契约](../src/mono-web/contracts/src/remote-client.ts)。默认启用和授权情况由宿主决定。`mono.subprocess` 的内置提供者面向 Windows、Linux 和 macOS。

## 服务索引

| Remote 服务 | 中文名称 | 方法数 | 事件数 |
| --- | --- | ---: | ---: |
| `mono.artwork-host-service` | 封面资源 | 4 | 0 |
| `mono.audio-effects-host-service` | 音效处理宿主 | 12 | 1 |
| `mono.audio-effects-control-host-service` | 均衡器和音效 | 4 | 0 |
| `mono.audio-output-host-service` | 音频输出 | 5 | 2 |
| `mono.background-media-host-service` | 背景媒体资源 | 4 | 0 |
| `mono.desktop-lyrics-host-service` | 共享歌词展示数据 | 5 | 1 |
| `mono.download-host-service` | 下载任务 | 9 | 1 |
| `mono.event-reporting-host-service` | 事件记录 | 3 | 0 |
| `mono.file-operations-host-service` | 文件和目录操作 | 14 | 0 |
| `mono.search-history-host-service` | 搜索历史 | 1 | 0 |
| `mono.library-host-service` | 本地曲库 | 12 | 4 |
| `mono.playlist-host-service` | 歌单 | 6 | 1 |
| `mono.favorite-host-service` | 收藏 | 3 | 1 |
| `mono.local-lyrics-host-service` | 本地歌词 | 2 | 0 |
| `mono.log-host-service` | 本地运行日志 | 4 | 1 |
| `mono.playback-host-service` | 播放控制 | 24 | 8 |
| `mono.playback-queue-host-service` | 播放队列 | 11 | 1 |
| `mono.plugin-manager-host-service` | 插件管理 | 1 | 1 |
| `mono.settings-host-service` | 插件设置 | 5 | 1 |
| `mono.sleep-timer-host-service` | 定时关闭 | 5 | 1 |
| `mono.music-source-host-service` | 统一音源服务 | 7 | 1 |
| `mono.file-storage-host-service` | 文件存储 | 14 | 1 |
| `mono.subprocess` | 本地子进程 | 11 | 2 |
| `mono.track-info-host-service` | 曲目信息与封面编辑 | 6 | 0 |
| `mono.ui-language-host-service` | 界面语言 | 2 | 1 |
| `mono.ui-theme-host-service` | 界面主题 | 5 | 1 |
| `mono.wallpaper-engine-host-service` | Wallpaper Engine | 4 | 0 |

## 1. 封面资源 · `mono.artwork-host-service`

[artwork-remote.json](../src/mono-host/contracts/src/artwork-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `open` | 打开封面资源 | `artwork`、`original`、`trackId?` | 根据封面引用或歌曲 ID 获取可显示的封面资源，original 用于请求原图 |
| `close` | 关闭封面资源 | `id` | 按资源 ID 释放已打开的资源 |
| `palette` | 提取封面配色 | `pixels` | 从传入的像素数据提取颜色 |
| `readRemote` | 读取在线封面 | `url` | 按 URL 读取远程图片，供封面处理使用 |

### 事件

此服务未声明 Remote 事件。

## 2. 音效处理宿主 · `mono.audio-effects-host-service`

[audio-effects-host-remote.json](../src/mono-host/contracts/src/audio-effects-host-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `activate` | 启用处理宿主 | `{}` | 启动音效处理链 |
| `suspend` | 暂停处理宿主 | `{}` | 暂停音效处理链 |
| `getState` | 读取处理宿主状态 | `{}` | 查询启用状态和当前处理器 |
| `selectProcessor` | 选择处理器 | `id` | 按 ID 切换音效处理器 |
| `setEnabled` | 设置处理开关 | `enabled` | 设置音效处理是否开启 |
| `registerProcessor` | 注册处理器 | `name` | 由调用方登记自己的音频处理器 |
| `unregisterProcessor` | 注销处理器 | `{}` | 撤销调用方登记的处理器 |
| `listProcessors` | 列出处理器 | `{}` | 获取已注册的处理器选项 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 音效宿主状态变化 | `null` | 处理器或启用状态变化后，重新调用 getState 或 listProcessors |

## 3. 均衡器和音效 · `mono.audio-effects-control-host-service`

[audio-effects-remote.json](../src/mono-host/contracts/src/audio-effects-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `read` | 读取音效设置 | `{}` | 读取均衡增益、模式和效果链配置 |
| `update` | 更新音效设置 | `enabled`、`gains`、`mode?`、`effects` | 更新音效开关、频段增益、模式或效果参数 |
| `activate` | 激活均衡器 | `{}` | 激活内置音效处理 |
| `suspend` | 暂停均衡器 | `{}` | 暂停内置音效处理 |

### 事件

此服务未声明 Remote 事件。

## 4. 音频输出 · `mono.audio-output-host-service`

[audio-output-remote.json](../src/mono-host/contracts/src/audio-output-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `listDevices` | 列出输出设备 | `{}` | 枚举可用的系统音频输出设备 |
| `getState` | 读取输出状态 | `{}` | 读取当前输出选择和运行状态 |
| `selectDevice` | 切换输出设备 | `deviceId` | 选择设备或恢复系统默认输出 |
| `setVolume` | 设置音量 | `volume` | 更新播放器音量 |
| `setMuted` | 设置静音 | `muted` | 切换播放器静音状态 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 输出设备状态变化 | `null` | 收到通知后读取 getState，需要刷新选项时调用 listDevices |
| `outputDeviceFallback` | 输出设备断开后回退到系统默认设备 | `previousDeviceId` | 提示用户输出设备已回退 |

## 5. 背景媒体资源 · `mono.background-media-host-service`

[background-media-remote.json](../src/mono-host/contracts/src/background-media-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `openTheme` | 打开主题背景 | `themeId`、`slot` | 读取指定主题及背景槽位的媒体资源 |
| `openConfigured` | 打开当前背景 | `slot` | 读取用户已配置的背景媒体资源 |
| `openWallpaperPreview` | 打开壁纸预览 | `projectId` | 取得 Wallpaper Engine 项目的预览资源 |
| `closeResource` | 关闭背景资源 | `id` | 释放已打开的背景资源 |

### 事件

此服务未声明 Remote 事件。

## 7. 桌面原生服务（Desktop Rust）

| 服务 | 合约 | 职责 |
| --- | --- | --- |
| `mono.window-desktop-service` | [window/remote.json](../src/mono-desktop/src/plugins/window/remote.json) | 主窗口最小化、最大化、关闭、退出、隐藏到托盘、歌词窗口操作、系统字体 |
| `mono.tray-desktop-service` | [tray/remote.json](../src/mono-desktop/src/plugins/tray/remote.json) | 托盘原生动作、唤起主界面、领取页面入口请求 |
| `mono.shortcut-desktop-service` | [shortcut/remote.json](../src/mono-desktop/src/plugins/shortcut/remote.json) | 动作目录、保存/删除/更新/查询绑定、系统快捷键注册、触发绑定 |
| `mono.desktop-lyrics-host-service` | [desktop-remote.json](../src/mono-host/contracts/src/desktop-remote.json) | Host 共享歌词内容、播放时钟、解析及 `lyricsChanged` 事件 |

前三者仅在 Desktop 原生连接存在时注册到既有 Remote Gateway；Web 和独立 Host 不提供这些原生能力。申请 `services.call` 和对应方法权限后，例如唤起主窗口：

```ts
const tray = await ctx.remote.$mount({
  namespace: 'mono.tray-desktop-service',
  methods: ['openMainView'],
});
await tray.openMainView({ key: 'settings.page' });
```

`key` 为主窗口已注册入口，`params` 为目标入口的参数。Desktop 保留最新带页面键的请求，通过 `mainViewRequested` 事件通知主窗口，后者调用 `takeMainView()` 领取。Native 窗口的显示关闭等事件属于 `mono.window-desktop-service`，歌词数据事件仍属于 Host 的歌词服务。

## 8. 下载任务 · `mono.download-host-service`

[downloads-remote.json](../src/mono-host/contracts/src/downloads-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `snapshot` | 读取下载列表 | `{}` | 获取下载任务和记录的当前快照 |
| `pause` | 暂停下载 | `id` | 按任务 ID 暂停下载 |
| `resume` | 继续下载 | `id` | 按任务 ID 恢复下载 |
| `retry` | 重试下载 | `id` | 重新执行失败的下载任务 |
| `clearRecord` | 清除下载记录 | `id` | 清理下载列表里的指定记录 |
| `reveal` | 定位下载文件 | `id` | 在系统文件管理器中定位下载文件 |
| `deleteFiles` | 删除下载文件 | `id` | 删除指定下载记录关联的文件 |
| `saveLyrics` | 保存歌词文件 | `downloadDir`、`title`、`artist`、`lyrics`、`format` | 按标题、艺术家和指定格式保存歌词 |
| `saveCover` | 保存封面文件 | `downloadDir`、`trackId`、`trackPath?`、`title`、`artist`、`artworkUrl?`、`mimeType?`、`dataBase64?` | 按歌曲信息与封面来源将封面写入下载目录 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `event` | 下载任务更新 | `taskId`、`status`、`progress`、`filePath`、`lyricsPath`、`error` | 根据 taskId 更新列表中的进度、状态、文件路径或错误 |

## 9. 事件记录 · `mono.event-reporting-host-service`

[event-reporting-remote.json](../src/mono-host/contracts/src/event-reporting-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `record` | 记录事件 | `name`、`attributes` | 提交事件名和结构化属性 |
| `status` | 读取事件记录状态 | `{}` | 查看本地记录与上报通道的状态 |
| `flush` | 排空事件队列 | `{}` | 请求将待处理的事件尽快写入或发送 |

### 事件

此服务未声明 Remote 事件。

## 10. 文件和目录操作 · `mono.file-operations-host-service`

[file-operations-remote.json](../src/mono-host/contracts/src/file-operations-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `openDirectory` | 打开目录 | `path` | 在系统文件管理器中打开指定目录 |
| `beginSelection` | 开始文件选择 | `kind`、`multiple`、`title?`、`filters?` | 打开系统文件或目录选择器，返回选择任务标识 |
| `readSelection` | 读取选择结果 | `selectionId` | 查询选择任务的当前状态和所选条目 |
| `cancelSelection` | 取消文件选择 | `selectionId` | 按任务标识取消选择 |
| `stat` | 读取文件属性 | `path` | 查询指定条目的类型与元数据 |
| `listDirectory` | 列出目录内容 | `path`、`offset`、`limit` | 按偏移和数量分页读取目录条目 |
| `readChunk` | 分块读取文件 | `path`、`offset`、`maxBytes` | 从指定字节偏移读取文件 |
| `writeChunk` | 分块写入文件 | `path`、`offset`、`dataBase64`、`truncate` | 从指定字节偏移写入 Base64 数据，可指定截断 |
| `createFile` | 创建文件 | `path`、`name` | 在目录路径下以指定名称创建文件 |
| `createDirectory` | 创建子目录 | `path`、`name` | 在目录路径下以指定名称创建子目录 |
| `rename` | 重命名条目 | `path`、`name` | 修改文件或目录名称 |
| `remove` | 删除条目 | `path`、`recursive` | 删除文件或目录，按需递归 |
| `releaseEntry` | 释放条目句柄 | `id` | 回收文件或目录访问句柄 |
| `revealFile` | 定位文件 | `path` | 在系统文件管理器中显示指定文件 |

`stat({ path })` 返回 `path`、`name`、`kind`、`size`、`createdMs` 和 `modifiedMs`，两个时间字段是 Unix 毫秒，不支持时返回 `null`。常规文件操作不再传选择条目 ID；`readSelection` 仍返回带 `id` 的条目，用于曲库导入和文件资源授权，`releaseEntry` 一并保留。

操作范围由 Rust 检查：用户选中的文件或目录及其内部路径；已导入的本地曲库文件在同时具有 `library.read` 与 `files.read` 时可直接调用 `stat` / `readChunk`，不授权其父目录或写入删除权限。音频内部标签仍由曲目信息服务解析。

### 事件

此服务未声明 Remote 事件。

## 11. 搜索历史 · `mono.search-history-host-service`

[history-remote.json](../src/mono-host/contracts/src/history-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `updateSearchHistory` | 更新搜索历史 | `action`、`limit`、`keyword` | 按 action 操作搜索历史，并应用保存数量限制 |

### 事件

此服务未声明 Remote 事件。

## 12. 本地曲库 · `mono.library-host-service`

[library-remote.json](../src/mono-host/contracts/src/library-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `list` | 列出全部歌曲 | `{}` | 读取曲库歌曲 |
| `latest` | 列出最近添加 | `{}` | 读取最近入库的歌曲 |
| `recent` | 列出最近播放 | `{}` | 读取最近播放的歌曲 |
| `search` | 搜索本地歌曲 | `query` | 按关键词返回匹配歌曲、最近记录及统计 |
| `statistics` | 读取曲库分组统计 | `directories`、`query`、`unknownArtist` | 返回专辑、艺术家和文件夹分组及其歌曲数据 |
| `directories` | 读取扫描目录 | `{}` | 获取已配置的本地音乐文件夹 |
| `setDirectories` | 保存扫描目录 | `paths` | 更新曲库的目录配置 |
| `startScan` | 启动扫描 | `paths` | 扫描指定目录并返回扫描任务标识 |
| `scanResult` | 读取扫描结果 | `jobId` | 按任务 ID 查询扫描结果 |
| `cancelScan` | 取消扫描 | `jobId` | 按任务 ID 请求取消扫描 |
| `scanState` | 读取扫描状态 | `{}` | 查询曲库当前的扫描状态 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 曲库变化 | `null` | 扫描或曲库写入后刷新 list、search 或 statistics |
| `recentChanged` | 最近播放变化 | `null` | 播放历史变化后重新读取 recent |
| `scanProgress` | 扫描进度变化 | `null` | 收到通知后调用 scanState 或按任务 ID 查询 scanResult |
### 收藏 · `mono.favorite-host-service`

[favorite-remote.json](../src/mono-host/contracts/src/favorite-remote.json)

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `favorites` | 列出收藏 | `{}` | 读取已收藏的歌曲 |
| `addFavorite` | 收藏歌曲 | `track` | 把歌曲加入收藏 |
| `removeFavorite` | 取消收藏 | `id` | 按歌曲 ID 从收藏中移除 |

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `favoritesChanged` | 收藏变化 | `null` | 收藏增删后重新读取 favorites |

### 歌单 · `mono.playlist-host-service`

[playlist-remote.json](../src/mono-host/contracts/src/playlist-remote.json)

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `playlists` | 列出歌单 | `{}` | 读取歌单及其数据 |
| `createPlaylist` | 创建歌单 | `name`、`tracks`、`cover` | 按名称及可选歌曲、封面创建歌单 |
| `renamePlaylist` | 重命名歌单 | `id`、`name` | 按歌单 ID 更新名称 |
| `updatePlaylistCover` | 更新歌单封面 | `id`、`cover` | 设置指定歌单的封面 |
| `deletePlaylist` | 删除歌单 | `id` | 按 ID 删除歌单 |
| `editPlaylistTracks` | 编辑歌单歌曲 | `id`、`tracks`、`add` | 通过 add 指定把歌曲加入或移出歌单 |

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `playlistsChanged` | 歌单变化 | `null` | 歌单或成员变更后重新读取 playlists |

## 13. 本地歌词 · `mono.local-lyrics-host-service`

[local-lyrics-remote.json](../src/mono-host/contracts/src/local-lyrics-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `resolve` | 查找本地歌词 | `track` | 按曲目查找并读取本地歌词来源 |
| `parseLyrics` | 解析本地歌词 | `content`、`format` | 按内容和格式解析歌词 |

### 事件

此服务未声明 Remote 事件。

## 14. 运行日志 · `mono.log-host-service`

[运行日志插件说明](../src/mono-web/src/plugins/runtime-log/README.md)

旧的日志记录与上报服务已停用。运行日志只在本地留存，不走上报通道。

## 16. 播放控制 · `mono.playback-host-service`

[playback-remote.json](../src/mono-host/contracts/src/playback-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `isPlaying` | 查询播放状态 | `{}` | 判断音频是否正在播放 |
| `pause` | 暂停播放 | `fade` | 暂停当前歌曲，可指定淡出行为 |
| `stop` | 停止播放 | `fade` | 停止当前播放，可指定淡出行为 |
| `seek` | 跳转进度 | `seconds` | 跳转到指定秒数 |
| `setSpeed` | 设置倍速 | `speed` | 更新播放速度 |
| `resume` | 继续播放 | `{}` | 恢复已暂停的歌曲 |
| `changeQuality` | 切换在线音质 | `quality`、`startPosition`、`providerId?`、`sourceId?`、`track?` | 按音源、曲目和音质 ID 切换资源，可指定起播位置 |
| `readSession` | 读取播放会话 | `{}` | 获取上次保存的播放会话 |
| `readState` | 读取播放器状态 | `{}` | 查询当前音频、进度、时长和控制状态 |
| `playTrackById` | 按曲库 ID 播放 | `trackId` | 按本地曲库曲目 ID 点播，保留现有队列 |

| `readBehavior` | 读取播放行为 | `{}` | 读取播放过渡、音质回退和失败处理设置 |
| `updateBehavior` | 更新播放行为 | 设置字段补丁 | 保存并返回当前播放行为设置 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `ended` | 曲目播放结束 | `null` | 收到通知后更新结束状态，必要时读取队列和播放状态 |
| `error` | 播放错误 | `string` | 读取字符串载荷，用于错误提示或诊断 |
| `playbackStatusChanged` | 播放状态变化 | `{ status }` | 状态切换为 `playing`、`paused` 或 `stopped` 时推送，免回执 |
| `advanced` | 播放已切歌 | `source`、`track`、`position` | 使用 source、track 和 position 同步当前曲目 |
| `coverChanged` | 歌曲封面变化 | `id`、`path`、`artwork`、`associatedArtwork`、`coverVersion` | 根据歌曲 ID 和封面版本刷新对应封面 |
| `state` | 播放器状态更新 | `currentPath`、`position`、`isPlaying`、`duration`、`volume`、`speed`、`isMuted`、`sourceType`、`activeCachePath`、`isBuffering`、`isCrossfading`、`lastError` | 使用进度、播放状态、音量等载荷更新播放栏 |
| `spectrum` | 音频频谱 | `bands`，每项包含 `lowHz`、`highHz`、`level`。检测到起音时另有 `onset`（`id`、`positionSeconds`、`strength`），后续帧短暂重复同一 ID | 订阅选项传入整数 `bandCount`（1–128）。暂停或停止时 `bands` 为空，可用于让动效回落。需要 `playback.read` 和 `services.subscribe`。 |
| `audioFrame` | 音频采样帧 | `sequence`、`sampleRate`、`channels`、`samplesF32Le` | 按序号、采样率和声道解码 samplesF32Le，用于音频可视化 |
| `behaviorChanged` | 播放行为变化 | 播放行为配置 | 同步配置变化 |

### 播放队列 · `mono.playback-queue-host-service`

[playback-queue-remote.json](../src/mono-host/contracts/src/playback-queue-remote.json)

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `next` | 播放下一首 | `{}` | 按队列和播放模式切到下一首 |
| `previous` | 播放上一首 | `{}` | 按队列和播放模式切到上一首 |
| `readQueue` | 读取播放队列 | `{}` | 获取当前队列及当前项 |
| `insertNext` | 插入为下一首 | `track` | 将曲目插入队列的下一播放位置 |
| `append` | 追加到队列 | `track` | 把曲目加到队列末尾 |
| `remove` | 移出队列 | `source` | 按播放来源标识移除队列项 |
| `setPlaybackMode` | 设置播放模式 | `playbackMode` | 更新循环、顺序或随机等模式 |
| `restoreQueue` | 恢复播放队列 | `onlyIfEmpty?`、`tracks`、`playbackMode`、`seamlessPlayback`、`crossfadePlayback`、`crossfadeDurationMs`、`currentSource`、`currentTime` | 恢复队列、歌曲位置和进度，可限定空队列时执行 |
| `startQueue` | 开始播放队列 | `tracks`、`playbackMode`、`seamlessPlayback`、`crossfadePlayback`、`crossfadeDurationMs`、`requestedSource`、`startPosition` | 提交队列及播放参数，开始播放指定歌曲 |
| `replaceQueue` | 替换播放队列 | `tracks`、`playbackMode`、过渡设置 | 替换当前队列 |
| `playQueueIndex` | 按队列位置播放 | `index` | 播放指定索引的歌曲 |

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `queue` | 播放队列变化 | `null` | 收到通知后调用 readQueue 刷新队列 |


## 17. 插件管理 · `mono.plugin-manager-host-service`

[plugin-manager-remote.json](../src/mono-host/contracts/src/plugin-manager-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `snapshot` | 读取插件条目快照 | `{}` | 读取宿主插件条目及其运行状态 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 插件条目变化 | `null` | 插件安装或运行状态变化后重新调用 snapshot |

## 18. 插件设置 · `mono.settings-host-service`

[settings-remote.json](../src/mono-host/contracts/src/settings-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `register` | 注册设置命名空间 | `namespace`、`defaults`、`schema` | 由所属插件声明默认值与字段校验规则 |
| `unregister` | 注销设置命名空间 | `namespace` | 撤销调用方注册的设置声明 |
| `read` | 读取设置 | `namespace` | 读取指定命名空间的有效设置 |
| `update` | 更新设置 | `namespace`、`patch` | 将 patch 写入指定命名空间 |
| `reset` | 重置设置 | `namespace` | 把指定命名空间恢复到默认设置 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 设置变化 | `namespace` | 通过 namespace 判断受影响的设置，再调用 read |

## 19. 定时关闭 · `mono.sleep-timer-host-service`

[sleep-timer-remote.json](../src/mono-host/contracts/src/sleep-timer-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `get` | 读取定时任务 | `{}` | 获取倒计时与结束动作 |
| `start` | 启动定时任务 | `minutes`、`action` | 按分钟和结束动作启动倒计时 |
| `clear` | 清除定时任务 | `{}` | 取消当前倒计时 |
| `pause` | 暂停定时任务 | `{}` | 冻结当前剩余时间 |
| `resume` | 恢复定时任务 | `{}` | 继续暂停的倒计时 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 定时状态变化 | `action`、`endsAtMs`、`isActive`、`isPaused`、`remainingSeconds`、`totalSeconds` | 使用载荷同步倒计时、暂停状态和结束动作 |

## 20. 统一音源服务 · `mono.music-source-host-service`

[sources-remote.json](../src/mono-host/contracts/src/sources-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `qualities` | 查询音质选项 | `sourceRaw?`、`sourceId`、`trackId` | 按音源和曲目信息取得音质列表 |
| `resolveCover` | 解析封面 | `sourceRaw?`、`sourceId`、`trackId` | 按音源和曲目信息获取封面资源 |
| `listSources` | 列出来源 | `capability` | 按音乐、歌词或封面能力筛选可用来源 |
| `resolveLyrics` | 解析在线歌词 | `playbackGuard?`、`sourceId`、`trackId`、`detail?`、`sourceRaw?` | 按音源和曲目信息请求歌词，可用 playbackGuard 约束当前播放归属 |
| `search` | 搜索候选曲目 | `keyword`、`capability`、`sourceId`、`cursor?`、`limit?` | 按关键词、能力和音源搜索候选列表，支持游标 |
| `resolveMusic` | 解析播放资源 | `sourceRaw?`、`sourceId`、`trackId`、`qualityId`、`detail?` | 按音源、曲目和音质请求播放 URL 及资源信息 |
| `downloadMusic` | 提交歌曲下载 | `sourceId?`、`trackId?`、`downloadDir`、`track?`、`qualityId?`、`lyricFormat?`、`trackLyrics?`、`qualityFallback?`、`url?`、`title?` | 按音源曲目或直接 URL 提交下载 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `sourcesChanged` | 可用来源变化 | `null` | 音源可用性变化后按所需能力重新调用 listSources |

## 21. 文件存储 · `mono.file-storage-host-service`

[storage-files-remote.json](../src/mono-host/contracts/src/storage-files-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `openResource` | 打开存储资源 | `id` | 按文件 ID 获取可访问的资源 |
| `closeResource` | 释放存储资源 | `id` | 释放已打开的资源 |
| `begin` | 开始文件写入 | `area`、`name`、`size` | 在指定存储区域开始上传 |
| `writeChunk` | 写入上传分块 | `uploadId`、`offset`、`dataBase64` | 将 Base64 分块写入指定上传任务 |
| `commit` | 提交文件写入 | `uploadId` | 完成上传并发布文件 |
| `abort` | 取消文件写入 | `uploadId` | 取消未完成的上传 |
| `stat` | 读取存储文件属性 | `area`、`id` | 按区域和文件 ID 查询属性 |
| `readChunk` | 分块读取存储文件 | `area`、`id`、`offset`、`maxBytes` | 按区域、文件 ID 和字节偏移读取内容 |
| `list` | 列出存储文件 | `area`、`offset`、`limit` | 分页列出区域内的文件 |
| `delete` | 删除存储文件 | `area`、`id` | 删除区域内指定文件 |
| `cacheStatus` | 读取缓存用量 | `{}` | 查询应用缓存的占用情况 |
| `clearCache` | 清理缓存 | `{}` | 清理可删除的应用缓存 |
| `getCacheDirectory` | 查询缓存目录 | `{}` | 只读查询，当前目录固定为宿主默认目录，临时目录仅供参考 |

第三方插件通过上述文件接口使用 `area: "cache"` 存储区。宿主按插件 ID 隔离文件，读、写、删除分别需要 storage.files.read、storage.files.write、storage.files.delete 权限。插件无需拼接磁盘路径。查询全局缓存目录不授予文件读写权限，清理播放器缓存也不会删除插件私有文件。

### 事件

`cacheChanged` 在缓存内容或清理结果变化后通知设置卡片。音频 Worker 通过本地缓存能力分块写入，并在完整后发布。封面生成模块通过缓存能力写入对应的文件。

## 22. 本地子进程 · `mono.subprocess`

[subprocess-remote.json](../src/mono-host/contracts/src/subprocess-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `resolveExecutable` | 解析可执行文件 | `command`、`envMode`、`env` | 按命令和环境查找程序路径 |
| `spawn` | 启动子进程 | `requestId`、`startupTimeoutMs`、`spec`、`restart?` | 按请求 ID 和启动规格创建受管进程，可配置重启 |
| `claim` | 领取进程句柄 | `processId`、`generation?` | 确认已接收启动结果并接管进程引用 |
| `write` | 写入标准输入 | `processId`、`dataBase64`、`generation?` | 将 Base64 数据写入子进程 stdin |
| `closeStdin` | 关闭标准输入 | `processId`、`generation?` | 关闭 stdin，向子进程传递输入结束 |
| `readOutput` | 读取进程输出 | `processId`、`stream`、`offset`、`maxReadBytes`、`generation?` | 按流和字节偏移读取保留输出，用于补读 |
| `getState` | 查询进程状态 | `processId`、`generation?` | 读取进程阶段、退出状态和流统计 |
| `wait` | 等待直接子进程退出 | `processId`、`generation?` | 等待直接子进程结束并读取状态 |
| `waitForTree` | 等待受管进程树退出 | `processId`、`generation?` | 非破坏性等待受管范围结束 |
| `terminate` | 终止受管进程 | `processId`、`deadlineMs`、`generation?` | 在指定期限内请求终止并清理进程树 |
| `release` | 释放进程记录 | `processId`、`generation?` | 回收已结束进程的句柄和输出记录 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `stateChanged` | 子进程状态变化 | `processId`、`pid`、`phase`、`startedAt`、`exitedAt`、`elapsedMs`、`exitCode`、`signal`、`terminationRequested`、`treeExited`、`treeStatus`、`stdout`、`stderr`、`generation`、`restart` | 按 processId 和 generation 更新状态，结合流统计判断是否需要补读 |
| `output` | 子进程输出 | `processId`、`stream`、`offset`、`retainedFrom`、`nextOffset`、`totalBytes`、`lossy`、`eof`、`dataBase64`、`generation` | 按 stdout 或 stderr 和偏移处理分块，发生缺口时调用 readOutput |

## 23. 曲目信息与封面编辑 · `mono.track-info-host-service`

[track-info-remote.json](../src/mono-host/contracts/src/track-info-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `readAudioInfo` | 读取音频属性 | `request` | 获取指定歌曲的编码、码率、采样率等信息 |
| `updateMetadata` | 修改歌曲元数据 | `request` | 保存标题、艺术家、专辑等曲目标签 |
| `refreshDuration` | 重新读取歌曲时长 | `request` | 从音频文件刷新曲目时长 |
| `updateCover` | 更新歌曲封面 | `request` | 保存指定歌曲的新封面 |
| `cropCover` | 裁剪歌曲封面 | `request` | 按请求参数裁剪封面 |
| `readCoverOriginal` | 读取原始封面 | `request` | 取得供编辑或展示使用的原封面 |

### 事件

此服务未声明 Remote 事件。

## 24. 界面语言 · `mono.ui-language-host-service`

[ui-language-remote.json](../src/mono-host/contracts/src/ui-language-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `snapshot` | 读取语言快照 | `{}` | 获取当前语言和可用翻译数据 |
| `publish` | 发布语言快照 | 语言快照对象，例如 `{ locale, packs }` | 由 `mono.ui-language` 发布当前语言运行时状态 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 界面语言变化 | 语言快照对象 | 接收新语言快照并重新渲染界面文字 |

## 25. 界面主题 · `mono.ui-theme-host-service`

[ui-theme-service-remote.json](../src/mono-host/contracts/src/ui-theme-service-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `listThemes` | 列出主题 | `{}` | 读取内置、自定义主题及当前选择 |
| `saveCustomTheme` | 保存自定义主题 | `theme`、`activate` | 保存主题，可同时激活 |
| `deleteCustomTheme` | 删除自定义主题 | `id` | 按 ID 移除自定义主题 |
| `selectTheme` | 选择界面主题 | `id` | 按主题 ID 切换主题 |
| `writeStartupBackground` | 保存启动背景 | `value` | 写入启动界面使用的背景值 |

### 事件

| 事件名 | 中文名称 | 载荷 | 触发与用法 |
| --- | --- | --- | --- |
| `changed` | 主题变化 | `null` | 主题列表或选中项变化后重新调用 listThemes |

## 26. Wallpaper Engine · `mono.wallpaper-engine-host-service`

[wallpaper-remote.json](../src/mono-host/contracts/src/wallpaper-remote.json)

### 方法

| 方法名 | 中文名称 | 入参 | 用途 |
| --- | --- | --- | --- |
| `listWallpaperEngineProjects` | 列出壁纸项目 | `manualRoot` | 扫描并读取 Wallpaper Engine 项目，可指定目录 |
| `startWallpaperEngineScene` | 启动场景壁纸 | `projectId` | 按项目 ID 启动场景 |
| `getWallpaperEngineSceneStatus` | 读取场景状态 | `{}` | 查询壁纸场景运行情况 |
| `stopWallpaperEngineScene` | 停止场景壁纸 | `sessionId` | 按会话 ID 停止场景 |

### 事件

此服务未声明 Remote 事件。

## 通用多轨混音（由第三方插件提供 PCM）

同一 `mono.audio-effects-host-service` 面向任意获得授权的插件。Mono 负责时间对齐、混合与输出，不要求某个 AI 模型、固定轨道名称或固定轨道数量。混音发生在均衡器及后续音频效果处理之前。

### 方法与权限

| 方法 | 参数 / 行为 | 权限 |
| --- | --- | --- |
| `getMix({})` | 当前 `source`、`provider`、`tracks`、`format`、按 ID 的 `gains`、`bypass`、实时 `streamSession/segments` | `services.call`、`playback.read` |
| `loadMix({source,cache,tracks,format,appendOnly?,bypass?})` | 提交调用插件自己生成的多轨 PCM，首次开启或显式更换提供者；`appendOnly: true` 只追加到同一有效会话/相同格式，防止过期后台抢占 | `services.call`、`audio.process`、`playback.control` |
| `setMixGains({source,gains,bypass?})` | 调节任意现有轨道 ID，增益 0–2；普通增益调整启用混音，`bypass: true` 原曲旁路，保留已载入缓存；`gains: {}` 可单独切换旁路 | 同上 |
| `clearMix({streamSession?})` | 关闭当前混音。后台清理自己的实时会话才传会话 ID，不能误清别的提供者 | 同上 |

`source` 必须等于当前实际加载的播放服务音源标识（本地或在线）；宿主从调用者身份派生它自己的数据根目录及提供者实例。其他授权插件可以调节已有混音，也能提交自己生成的多轨 PCM；提供者关闭或撤销时由宿主释放其数据。混音不会调用播放、切歌或拖动接口。

### PCM 与实时片段格式

- `tracks`：1–16 个 `{id,name}`，唯一稳定 ID（英文字母、数字、`-._`），名称自由定义；没有固定人声、鼓或其他轨道要求。
- `format`：`{sampleRate,channels,sampleFormat}`，采样率 8–192 kHz、1 或 2 声道、`f32le`（有限浮点 PCM，归一化 ±1，允许 ±32 预留混音余量）或 `s16le`（标准有符号 PCM ÷32768）。轨道采用统一 PCM 格式；每一采样帧按声明顺序交错存储各轨的各声道。帧字节数 = 轨数 × 声道数 × 单样本字节数。
- `cache`：调用插件数据目录下 `output/track-mix-v1/<UUID>/<index>.pcm`；索引 `0` 对应歌曲 0–4 秒，`1` 对应 4–8 秒，依次类推。每片段最多 `sampleRate*4` 帧，尾段可短。已写完的不可变片段原子提交，后续片段使用同一会话，`appendOnly: true`。小型完整混音可使用 `output/track-mix-v1/<UUID>/mix.pcm`（不超过 128 MiB）；大型/实时音频应分段。
- 音频线程只从内存读 PCM，根据源播放时间和提供者 PCM 采样率取样。按总样本字节预算 128 MiB 淘汰最旧片段（另限制最多 64 段），不依赖固定六轨缓存大小。当前片段缺失时自动播放原曲，有数据后平滑混合。各轨默认增益 1，默认输出提供者合成的混音；若要明确播放原曲须 `bypass: true`。

例如自定义双轨提供者：

```ts
await remote.call('mono.audio-effects-host-service', 'loadMix', {
  source: currentPlaybackSource,
  tracks: [{ id: 'voice', name: '人声' }, { id: 'backing', name: '伴奏' }],
  format: { sampleRate: 48000, channels: 2, sampleFormat: 'f32le' },
  cache: `output/track-mix-v1/${sessionId}/0.pcm`,
})
await remote.call('mono.audio-effects-host-service', 'setMixGains', {
  source: currentPlaybackSource, gains: { voice: 0, backing: 0.8 },
})
```

插件通过 `mono.playback-host-service.readState()` 或已有播放事件获得源时间，决定下一段先处理哪里；读取当前 `getMix().segments` 可以知道哪些片段仍在内存。Mono 不负责插件侧的算法推理。需要当前歌曲 PCM 的插件应调用下面的播放服务，不自行读取歌曲路径或网络地址。

### 读取当前播放歌曲的 PCM 窗口

`mono.playback-host-service.readCurrentPcm()` 只处理宿主已经加载并授权的当前播放源，权限为 `services.call`、`playback.analysis.read`。不会请求其他歌曲、不自行重新下载在线音频，也不会移动播放解码器或播放位置。输入 `expectedSource` 是与 `readCurrent().source` 比较的会话防错标识，不是调用者指定的待打开路径。

```ts
const current = await remote.call('mono.playback-host-service', 'readCurrent', {})
const window = await remote.call('mono.playback-host-service', 'readCurrentPcm', {
  expectedSource: current.source,
  startSeconds: Math.max(0, current.position - 1.5),
  durationSeconds: 7,
})
```

- `ready`：返回 `generation`、`sourceKey`、`startFrame`、`frames`、`sampleRate:44100`、`channels:2`、`sampleFormat:'f32le'`、`path` 与 `eof`。`path` 是调用插件自身数据目录 `pcm-windows/<UUID>.f32` 的已提交 PCM 窗口（立体声交错浮点样本），消费后删除该临时文件；宿主回收滞留文件。每次最多 10 秒，最多 16 个未消费窗口。
- `buffering`：在线播放目前已有的本地音频缓存还不足以解码该完整窗口。稍后重试，正常播放不受影响。独立解码器只能读缓存已经提交的字节区间，缺失部分绝不会补零或当作有效音频。在线压缩缓存未整曲完成时，已缓存完整的时间范围也可先解码。
- `notLoaded`：所选歌曲尚未实际加载到播放进程。
- `stale`：当前歌曲或播放代次已变化，丢弃旧任务。
- `eof`：当前真实音频结束，无可读取帧。

同一分离会话后续读取传回 `generation`，用 `sourceKey` 标识该代当前 PCM；切歌后启动新会话。此接口只导出当前已授权本地/已有缓存的 PCM，不暴露缓存原始路径或要求客户端二次获取音源。
