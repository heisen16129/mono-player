# 歌词页插件开发流程

本文区分当前实现与后续事件同步方案。文档本身不会改变现有插件行为。

## 1. 职责划分

- 播放后端确认当前歌曲，推送 `advanced`，通过 `state` 发布播放状态。
- Mono 前端维护当前歌曲、关联歌词、歌词格式和解析后的歌词行。
- 歌词页插件负责显示封面、歌词、逐字高亮及视觉动效。
- 歌词正文变化时才解析；播放时只推进时间，不重复解析正文。
- 队列用于管理播放顺序，不作为歌词页当前歌曲的数据源。

## 2. 当前实现

经典 Mono 歌词页直接接收宿主响应式 `context`，没有快照轮询。

隔离页面中的 Apple Music、MineRadio 当前通过 `lyrics.snapshot` 查询宿主：

| 插件 | 查询间隔 | 时间推进 |
| --- | --- | --- |
| Apple Music | 一次请求结束后等待 450ms | 本地逐帧时钟，在下一次快照时校准 |
| MineRadio | 一次请求结束后等待 350ms | 适配层播放时钟驱动原渲染器 |

当前 MineRadio 已恢复完整快照流程，仍会比较歌词内容；先前加入的歌词版本号和省略正文机制已撤销。不能把事件同步方案描述为已完成。

## 3. 页面初始化

1. 通过 `connectPageHost()` 连接宿主。
2. 使用 `host.describe` 获取允许调用的方法及权限。
3. 加载插件配置并监听配置变化。
4. 获取一次 `lyrics.snapshot`，恢复打开页面之前已经开始的播放。
5. 初始化封面、解析后的歌词行、播放时间和播放状态。
6. 启动渲染循环；关闭页面时停止计时器、动画、订阅和服务连接。

当前调用：

```ts
const snapshot = await client.request('lyrics.snapshot', {});
```

快照读取每次都会经过宿主授权检查。

## 4. 当前歌词快照

以 `src/mono-web/contracts/src/lyrics-style.ts` 的 `LyricsStyleSnapshot` 为准：

- `title`、`artist`、`album`：显示信息。
- `cover`：宿主选定的封面地址。
- `associatedArtwork`：可选的关联封面地址。
- `lines`：Mono 已解析的歌词行；包含 `text`、`time` 和可选 `words`。
- `words`：逐字文本、开始秒数与可选持续秒数。
- `currentTime`、`duration`：当前播放秒数及总时长。
- `isPlaying`：是否播放。
- `activeLyricIndex`：宿主计算的当前句位置。
- `lyricTimeOffset`：歌词时间偏移。
- `typography`、`background`、`variant`：文字、背景与样式配置。

所有歌词时间单位为秒。插件应适配 Mono 的解析结果，不再请求音源歌词接口。

## 5. advanced 切歌通知

播放服务 `mono.playback-host-service` 已开放 `advanced` 事件：

```ts
{
  source: string,
  track: object | null,
  position: number
}
```

`track` 已携带后端确认的当前歌曲。事件中已有的歌曲、封面和歌词信息应直接采用，不再查询同一份当前歌曲。

注意：`advanced.track` 是歌曲对象，不等同于包含解析后 `lines` 的 `LyricsStyleSnapshot`。歌曲歌词元数据与宿主解析后的歌词行是两个层次。本地播放通常可携带歌词；在线歌词也可能在切歌确认后异步补齐，不能假设每次事件都包含完整歌词。

后续事件同步目标：

1. 先建立订阅，再读取一次初始状态；初始化期间收到的新切歌事件优先，避免旧查询覆盖新歌曲。
2. 收到 `advanced` 立即替换当前歌曲，重置旧歌曲的歌词与时钟。
3. 使用事件已有数据，不额外查询当前歌曲，也不刷新队列来推断当前歌曲。
4. 将事件中的歌词交给 Mono 的解析流程；解析完成后把结果同步给插件。
5. 歌词未就绪时显示“正在加载歌词”；确定没有歌词或失败后再显示对应提示。
6. 异步解析结果必须匹配当前歌曲；旧歌曲结果到达时丢弃。

订阅形式：

```ts
const playback = await client.remote.$mount({
  namespace: 'mono.playback-host-service',
  methods: [],
  events: ['advanced', 'state', 'coverChanged'],
});
const subscription = await playback.$subscribe('advanced', event => {
  // 采用 event.track，更新当前歌曲。
});
```

插件须声明服务依赖，并具备相应的 `playback.read`、`services.subscribe` 权限。歌词、文件读取按实际服务策略授权。

当前 Apple Music、MineRadio 尚未按上述目标完整接入切歌事件。宿主解析结果及关联歌词变更也需要配套同步，不能只增加一个 advanced 订阅就删除全部轮询。

## 6. 播放时钟

复用现有 `mono.playback-host-service.readState` 和 `state`，不新增重复的时钟接口。

- 初始化读取一次 `readState()`。
- 订阅 `state`，校准播放位置、播放状态和倍速。
- 收到 `advanced` 时采用新歌曲位置，重置上一首的时钟。
- 在插件本地逐帧推进，不每帧请求后端。

播放 `state` 使用 `currentPath`、`position`、`isPlaying`、`duration`、`speed` 等字段；初始化歌词快照使用 `currentTime`，不要混用字段名。

```text
播放中：时间 = position + (performance.now() - 接收时间) / 1000 × speed
暂停中：时间 = position
歌词时间 = 时间 + lyricTimeOffset
```

暂停、继续、跳转、倍速变化时重新建立时间锚点。状态必须匹配当前歌曲；旧状态不能覆盖新歌曲。`audioFrame` 只用于音频动效，不代替播放时钟。

经典 Mono 歌词页已经使用共享播放时钟：初始化读取状态，订阅播放事件，并在本地推进。第三方插件改造应复用相同原则，而不是继续轮询完整歌词快照。

## 7. 关联歌词和格式切换

关联歌词、取消关联、切换 LRC/YRC 等格式并不一定切歌，不能只依赖 `advanced`。

正确流程为：宿主歌词数据变化 → Mono 重新解析当前选定内容 → 插件替换歌词行 → 依据当前播放时间重新定位。

这是独立的歌词更新同步职责。现有快照轮询可以读到这些变化；将来改为事件同步时必须提供对应通知，不能编造当前尚未开放的事件名称。

## 8. 封面

一般插件可直接使用 `cover` 展示图片。

MineRadio 的封面粒子需要读取像素，目前按以下条件处理：

- `associatedArtwork` 有值：调用 `mono.artwork-host-service.readRemote({ url: associatedArtwork })`，使用返回的 `url`（Base64 Data URL）。同地址复用结果。
- `associatedArtwork` 无值：直接使用原 `cover`，Mono 本地封面不转 Base64。
- 异步封面结果只能用于对应地址，不能覆盖切换后的新封面。
- 获取失败应明确提示封面错误，不能停止歌词和时钟。
- 不使用原 MineRadio 的 `/api/cover`，不擅自给宿主图片追加尺寸参数。

封面服务调用需要 `services.call`、`files.read` 和服务依赖声明。`coverChanged` 可更新封面，但不能被当作歌词正文更新通知。

## 9. 样式预览

- 下方样式卡片使用插件缩略图，未提供时使用 Mono 默认示意卡片。
- “内置”大预览使用固定示例歌曲、示例封面与示例歌词。
- “实时”大预览使用当前播放内容。
- 预览与真实歌词页共用渲染器配置，关闭预览必须释放对应资源。

## 10. 验收场景

- 播放中打开页面能恢复当前歌曲和歌词。
- 连续切歌不保留上一首歌词、封面或时间。
- 本地歌词和异步在线歌词均正确更新。
- 暂停、继续、拖动进度、倍速变化时歌词位置正确。
- 关联、取消关联、切换格式后不需要重新切歌即可更新。
- 第三方关联封面可以通过封面服务供特效读取，本地封面直接使用。
- 关闭再打开页面无重复订阅、动画循环和失效连接。

## 11. 代码入口

- 宿主快照：`src/mono-web/src/plugin-host/pages/lyricsSnapshot.ts`
- 快照类型：`src/mono-web/contracts/src/lyrics-style.ts`
- 播放事件契约：`src/mono-host/contracts/src/playback-remote.json`
- 宿主插件适配：`src/mono-web/src/plugins/lyrics-renderers/externalPackages.ts`
- 经典歌词页：`src/mono-web/src/plugins/lyrics-page-ui/LyricsView.vue`
- Apple Music 同步：`plugins/apple-music-lyrics/ui/useLyricsStage.ts`
- MineRadio 同步：`plugins/mineradio-lyric/ui/main.js`
- MineRadio 渲染适配：`plugins/mineradio-lyric/ui/adapter.js.part`
- 封面接口：`src/mono-host/contracts/src/artwork-remote.json`

## 12. 确定的改造方案与实施顺序

本节是待实施方案，不代表现有插件已完成迁移。

### 12.1 同步职责

| 数据 | 初始化 | 后续更新 | 插件处理 |
| --- | --- | --- | --- |
| 当前歌曲 | 完整快照 | 现有 advanced | 直接采用事件中的歌曲，不重复查询 |
| 封面 | 完整快照 | advanced、现有 coverChanged | 更新图片或对应特效资源 |
| 已解析歌词 | 完整快照 | 待补齐的歌词变化通知 | 替换歌词行，根据当前时间定位 |
| 播放时钟 | 现有 readState | 现有 state | 校准锚点，本地逐帧推进 |
| 插件私有设置 | 配置读取 | 现有配置监听 | 更新插件自身参数 |
| 公共字体、颜色等 | 完整快照 | 待补齐的公共样式通知 | 只更新样式，不解析歌词 |

`lyrics.snapshot` 保留为页面初始化恢复接口。迁移完成后，不再周期性获取整份快照，不再对全部歌词做 JSON.stringify 比较，也不采用此前已撤销的歌词版本号与省略正文方案。

### 12.2 先补宿主通知

宿主负责产生两类更新：

1. **歌词变化通知**：切歌后的歌词就绪、关联歌词、取消关联、格式切换或时间偏移改变时，传递当前歌曲身份、解析后的歌词行、逐字时间、格式、偏移及加载状态。
2. **公共样式变化通知**：公共字体、字号、字重、透明度、歌词色、高亮色、光效等改变时，传递新的样式设置。

以上是职责和数据要求，正式事件名称、版本和载荷结构须在实现时写入契约，当前不得当成可调用的既有接口。通知必须按页面权限过滤；关闭页面后不得继续发送。

歌词解析由 Mono 统一承担。播放时间变化不触发解析；字体或颜色变化不触发解析。插件不因收到 advanced 而再次查询事件已经携带的歌曲数据。advanced 中的歌词元数据与宿主解析后的歌词行不能混为一谈；解析结果通过歌词更新通道送达。

### 12.3 提供共享同步模块

在现有隔离页面连接结构旁提供共用的歌词同步模块，统一负责：

- 建立播放事件、歌词更新、公共样式和配置订阅。
- 先订阅，再读取一次初始化快照与播放状态。
- 处理初始化竞态：查询期间收到的新数据优先，旧查询结果不能覆盖新数据。
- 检查歌词、封面异步结果对应的歌曲身份，丢弃旧歌曲结果。
- 本地播放时钟的校准、暂停、跳转和倍速处理。
- 页面关闭时取消订阅、停止动画、释放连接与图片资源。

同步逻辑不堆到各插件入口，也不把不同来源数据重新合并成高频完整快照。歌曲、歌词、时钟和样式独立更新，各渲染器只消费所需的数据。

### 12.4 插件迁移顺序

1. 完成宿主歌词、公共样式通知及共享同步模块。
2. 先迁移 MineRadio，保留其关联封面 readRemote 转换与鼠标交互修正。
3. 覆盖切歌、异步在线歌词、关联、取消关联、格式切换、暂停、跳转及样式变化。
4. 接通全部更新来源后，移除 MineRadio 完整快照轮询和歌词序列化比较。
5. 将 Apple Music、扇形歌词接入相同同步模块，再移除它们各自的完整快照轮询。
6. 更新本文与插件示例，记录实际事件名称、载荷和已迁移版本。

验收时应确认：不切歌也能更新关联歌词和字体颜色；连续切歌不串歌词；关闭再打开无重复订阅；不再周期性传输完整歌词。页面验证按用户要求由用户完成，不以构建成功代替实际显示验证。
