# Third-party UI slots

An enabled package may declare `modules[].uiSlots` in its manifest. For example:

```json
{
  "id": "display-options",
  "slot": "settings.lyrics.style.tab",
  "kind": "keyed",
  "label": "Display options",
  "view": "config",
  "order": 45,
  "fields": ["showDetails"]
}
```

The example requires a `showDetails` entry in the package's configuration schema
and an authorized `config.read` grant. Editing requires `config.write`.

- `label` renders plain text.
- `config` renders fields from the package schema and uses package configuration storage.
- `page` mounts the package's isolated page. The package must have one isolated web module.

The adapter uses Mono's existing list, keyed, single and chain registration.
List contributions receive a package-qualified ID. Keyed entries receive a
package-qualified key and are visible when the slot's consumer selects that key.
The lyrics settings catalog also registers keyed contributions as selectable tabs.
Single and chain contributions have lower default priority than built-in entries.
Contributions are removed when the package is disabled, uninstalled or replaced.
Host slot props are not passed to the isolated page by this adapter.

`startup.page` accepts a `single` contribution with `view: "page"` from
one isolated page module. Built-in `mono.startup-ui` and installed startup
plugins use the same page registry, sandbox and host connection. The selected
installed contribution is used if enabled and loadable. Otherwise Mono uses
its bundled contribution. The host draws a minimal
loading mark until the chosen page requests `startup.snapshot`. The response
contains `stage` and `ready`. After the
shell is ready, Mono allows 1.2 seconds for package lookup and 3 seconds
for a selected page to connect. A displayed animation stays visible for
at least 0.9 seconds.
An interactive page can pass `{ "interactive": true }` with its first
`startup.snapshot` request. If the response also has `interactive: true`,
the page can receive input. Send `startup.complete` when it is done.
While the main window has focus, Mono forwards Enter as a
`mono.startup.confirm` message with `apiVersion` over the page port.
Esc skips the animation.

An interactive page can opt into a translucent exit by making one additional
`startup.snapshot` request with `{ "exit": true }` before calling
`startup.complete`. When the main UI is ready, the response includes
`reveal: true` and Mono removes only the host backing, keeping the iframe above
the live UI. The package runs its own exit and calls `startup.complete` when
finished. Without `reveal: true` (older hosts, reduced motion or a shell that
isn't ready), keep the final frame and complete normally. Mono times out a
granted exit after 1.5 seconds.

The Appearance page owns a list slot `appearance.tabs` and a keyed panel
slot `appearance.tab`. The theme and startup-style plugins contribute a tab
and its panel independently. The active panel is mounted only while selected.
Startup style preference is stored separately from the theme. An explicit
enabled style is used on next launch. With no selection (including an older
automatic preference), or if the selected style is unavailable, Mono falls back
to the bundled page.
Startup packages may include a static `startup-preview.webp` at the archive root
(up to 800x600 pixels, 256 KiB). The style picker loads it only while the tab
is open. Packages without a valid preview show a placeholder.

The Plugins page keeps the Installed tab first and owns the list slot
`plugins.tabs` and the keyed panel slot `plugins.tab`. Trusted frontend
plugins can use `registerPluginPageTab` to contribute an ordered tab and a
panel under the same unique ID. Panels mount only while selected; removing a
contribution returns to Installed. The experimental marketplace is a local
preview and declares no marketplace network or install permissions.
Optional built-in plugins can contribute their own keyed control to
`plugins.card-control`. A control manages only the contributing feature;
package authorization and core built-in lifecycle rules are unchanged.

Registration coverage and UI integration are separate. Slot consumers that
select hard-coded keys or expect specialized component interfaces need a
documented adapter before a package contribution can appear or interact there.
Folia subtitle settings use the per-style plugin configuration and its declared defaults.

A lyrics renderer can scope a contribution to its registered styles with
`rendererIds`. Folia uses a scoped config contribution for its subtitle tab,
and a list contribution with `view: "default-background"` in
`settings.lyrics.background.types.rows` for styles with a built-in background.
Set `configKey` to the private boolean field declared in `privateFields` for each listed style. One default-background contribution can bind each style. The optional rendererThumbnails map provides base64 JPEGs keyed by renderer ID. Every key must be listed in rendererIds. The host limits each image to 24,000 encoded characters and each contribution to 200,000 encoded characters total.

An isolated page module can contribute a `page-dialog` action with a label and
an optional `speaker` or `plug` icon. Setting `requiresBackground: true` shows the
action only while the same package revision has a running host-owned background
instance. Miot uses this contribution in `player.controls.extra`.

A module may declare `privateServices` as a map from its exported service ID to
a list of consumer module IDs in the same package. Each consumer must declare
the service dependency. Mono checks the authenticated package, revision and module
during calls. A package service required by its own isolated page must declare
this scope before it can be called.

### Lyrics animation image controls

Declare `modules[].lyricsStyles[].imageControls` to render image controls directly in the
lyrics animation tab. Each control declares a `group`, `label`, and `storageKey` that
references a string field in the package configuration schema. Initialize this field to
`"[]"`. Controls can share that field by declaring distinct `kind` values.

`single` replaces the current image for the control. `previewSlots` adds numbered slots,
and `round` rounds the previews. `source` binds an existing choice field using
`{ key, custom, fallback }`. `enabledBy` binds a boolean in the same group and displays
the control after that toggle while it is enabled.

Image operations use the renderer module's authorized `mono.file-storage-host-service`
service. Preview requires `services.call`, `config.read`, and `storage.files.read`.
Edits also require `config.write`, `storage.files.write`, and `storage.files.delete`.

### Lyrics style layout and field dependencies

A declared lyrics style can set `edgeToEdge` for full-stage playback,
`fillPreview` for a full-height settings preview, and `expandedSettings` for
non-collapsible setting groups. Set `subtitleTracks` to include matched translation
and romanization in its playback snapshot. A field can declare
`visibleWhen: { key, equals }` to match another field in the same style.
Use a boolean for a switch or a declared option value for a select or radio field.

### Isolated page loopback connections

An isolated web module can declare `loopbackConnection: { serviceId, port }`.
The service must be a required dependency exported by a private Node module in
the same package, with the page listed in its consumer scope. Declare
`runtime.page.loopback` and `services.call` and obtain the user's permission.
For an authorized page, Mono permits HTTP and WebSocket connections to the
single declared port on `127.0.0.1`. The plugin's service authenticates its
requests.

### Host JS source contracts

A Host JS module declares each exported service in both `provides` and
`sourceContracts`. Supported contracts are `music` at `3.0.0` and
`lyrics`, `lyrics-companion`, or `covers` at `1.0.0`.
Companion lyrics services provide resolution without search. The host
registers eligible packages from the installed catalog using their current
authorized revisions and validates the service versions against the contracts.

A lyrics renderer module may declare `lyricsPresentation`. Use `edgeToEdge`
for a full-stage layout, `coverThumbnail` to show the current song cover in
the standard thumbnail, and `thumbnailAccent` for a six-digit hex accent
color. `animationFields` lists the configuration fields shown in the animation
tab in display order.


## 页面和组件替换

- 宿主按当前页面地址选择实现，不修改导航路由。已接入主内容的已注册页面、音乐池右栏和专辑页（含专辑详情）。已启用的独立插件页面也可作为目标，例如 `package.org.example.page` 对应布局 ID `package:org.example.page`。
- 通用整页替换：清单的隔离网页模块声明 `uiSlots: [{ "id": "download-page", "slot": "page.replacement", "kind": "keyed", "key": "page.downloads", "view": "page", "label": "下载页" }]`，并申请 `ui.page.replace`。被替换的页面不需要额外声明。
- 局部替换使用 `slot: "page.replacement.track-list"`，`key` 仍是页面 ID，内部地址为 `页面ID#track-list`。只有页面实际挂载的组件出口才可以被替换。歌曲工作区目前提供 `track-list`，原搜索、页头、导航和播放栏保留。
- 替换插件自带界面，在隔离网页中按需挂载。替换权限不会自动授予歌曲数据或播放控制；这些仍走各自的权限检查。旧封面墙清单的 `library.page-replacement` 继续对应 `page.all-songs`，不改既有安装包。
- 同一个目标只挂一个实现。关闭替换或挂载失败时恢复原页面；不增加页面内切换按钮。设置子页与歌词层仍按现有方式挂载。

- 主页布局只替换 App 的内容区，不替换根布局；App 保留背景、歌词、弹窗和通知。新版包的单一隔离网页模块必须声明 `uiSlots: [{ "id": "my-home", "slot": "shell.home-layout", "kind": "keyed", "key": "home", "view": "page", "label": "我的主页" }]`。声明不是启用操作，用户还须点「使用此插件作为主页」。没有新声明的旧包不能接管主页，没有旧整窗别名或自动迁移。停用、版本变化或加载失败时回到默认内容区，播放服务不重启。主页选择仅保存在当前会话。

### 整窗替换中的 Mono 设置入口

被用户激活的整窗插件可以自己绘制设置按钮。按钮可用时调用
`page.settings.entry({ visible: true })`，隐藏时报告 `visible: false`。
当宿主返回 `true`，点击按钮调用 `page.settings.open({})` 打开原生
Mono 设置。入口隐藏时 Mono 恢复自带按钮；常规插件预览不能调用
这个整窗动作。插件不需要上报图标坐标，也不能通过这个动作指定页面。

### 两种布局共用的 Mono 设置详情

由 Mono 设置打开的原生详情弹窗注册在 `shell.settings-overlays`。宿主在
默认布局或第三方整窗之外挂载一次。例如「偏好设置 → 歌词 → Mono」
仍然打开原有的歌词样式弹窗，第三方页面不需要声明或复制这个弹窗。
App 宿主声明并渲染这些公共插槽，不依赖默认布局的身份。跨布局的原生对话框使用 `shell.dialogs`，普通 `shell.overlay` 仍只属于默认内容布局。

### 整窗替换中的 Mono 原生歌词页

所有由用户激活的整窗替换共用同一个 Mono 原生歌词层，与插件 ID 无关。
插件可以自绘入口，先调用 `page.playback.available({})`；返回 `true` 后，
点击入口调用 `page.playback.open({})`。宿主要求现有的 `playback.control` 权限
且原生歌词页可用。普通预览不提供这两个动作，插件不能传歌曲、URL 或布局参数。

仅背景模式：整窗主页可以调用 page.playback.open({ showLyrics: false, blur, wallLyrics })，只露出 Mono 歌词页原来的背景。省略 showLyrics 保持完整歌词页行为；page.playback.background.close({}) 只撤销当前主页的背景请求，卸载主页也会自动撤销。

宿主在整窗内容上方打开当前歌曲的原生歌词页，不重播、不改进度或队列。
关闭歌词页回到原整窗页面；停用或切走整窗插件时，Mono 收起由这一整窗会话
打开的歌词页。插件无需自绘歌词层；未接入这个动作的插件不会自动新增按钮。

### 整窗替换与通知

Mono 通知由宿主的 `shell.notifications` 插槽渲染，位于整窗替换区域之外。
默认界面和任意整窗主页共用原有通知；更换主页不会重新挂载通知组件，
第三方主页也不需要声明插槽、重绘提示或申请新的权限。普通
`shell.overlay` 浮层仍跟随默认界面，不会随通知一起跨界面挂载。

整窗主页在具备 `library.read`、`playlists.read` 和 `playlists.write`
时，可用 `page.playlist.available({})` 检查 Mono 原生歌单选择器。
调用 `page.playlist.open({ trackId })` 时只传 Mono 本地曲库的歌曲 ID；
由宿主重新读取歌单并显示原生「添加到歌单」，包括「新建歌单」。

歌词页打开接口可传 moveBackground（默认 true，保持整页动画）。整窗主页需要让背景固定时，传 page.playback.open({ moveBackground: false })；本次关闭沿用同一选择，不根据主页透光状态决策。
