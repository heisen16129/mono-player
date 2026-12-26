# Mono 插件界面

新前端插件使用 `runtime: "client"`，归档入口为 `ui.mjs`。Client 插件可以渲染 HTML 元素、使用 CSS，也可以注册 Vue 组件；不要把 HTML 文件声明为插件入口。宿主只执行当前已授权版本的入口和校验过的资源。旧 HTML 插件包需要作者发布 Client 版。

## 页面和插槽

- 普通 Client 插件在 `ctx.effect()` 内把页面组件注册到 `main.page`，键使用 `package:<插件 ID>`。Mono 挂载和卸载组件，并在插件管理器提供「打开页面」。组件在卸载时释放自己创建的资源。插件的侧栏入口或播放器按钮可以通过 `mono.navigation.open(pageKey)` 打开同一页面。
- 首页替换在 `mono.slots` 的 `shell.home-layout` 注册键为 `home` 的组件，并在模块的 `uiSlots` 声明相同入口：`{ "id": "my-home", "slot": "shell.home-layout", "kind": "keyed", "key": "home", "view": "page", "label": "我的首页" }`。用户在插件管理选择「使用此插件作为主页面」。停用或新版本未授权时回到默认布局。
- 外观页的标签和面板分别由 `appearance.tabs` 和 `appearance.tab` 管理；插件页使用 `plugins.tabs` 和 `plugins.tab`。只有选中的面板会挂载。
- 偏好设置由 Client 提供组件，通过 `mono.slots` 注册到 `settings.tab`，在 `mono.ui-settings` 注册同一个标签键。读取和保存仍使用插件自己的配置权限，组件随插件停用一并撤销。

## 启动样式

Client 通过 `mono.startup.views.register({ id, component })` 注册组件，`id` 使用包 ID。注册回调应挂在插件生命周期中，停用时撤销。第三方模块必须同时声明对 `mono.startup.views` 的依赖和供目录发现的插槽：

```json
{ "id": "startup", "slot": "startup.page", "kind": "single", "view": "page", "label": "我的启动样式" }
```

组件收到 `shellReady`、`finish()`、`reveal()`。动画完成时调用 `finish()`；宿主仍会等主界面就绪。主界面就绪后，开门等效果可先调用 `reveal()`，完成后再调用 `finish()`。未就绪时保持宿主加载标记；未选中、停用、超时或不可用时回退到内置样式。设置独立于外观主题。

归档根目录可附一张静态 `startup-preview.webp`（最多 800×600、256 KiB）。仅在「外观 → 启动样式」打开时使用。

## 歌词动画和背景

Client 用 `mono.lyrics.renderers.register()` 注册歌词组件，用 `registerBackground()` 注册背景。渲染器通过宿主上下文读取歌词、播放状态和封面；封面 URL 直接使用，不另行改写。

渲染器可注册配置字段、预览组件和自定义图片编辑。图片存储仍使用相应的读取和写入权限。Folia 不再提供额外字幕页签。

## 后台服务

`privateServices` 可以把某个导出的服务限制在同包指定模块；消费者仍要声明依赖。Mono 按当前授权的包、修订版本和模块身份检查调用。

`host-js` 仍按 `sourceContracts` 声明标准音源接口：`music` 为 3.0.0，`lyrics`、`lyrics-companion`、`covers` 为 1.0.0。普通 Host JS 服务通过 `provides` 和 `remoteContract` 声明 Remote 接口。


## 原生托盘菜单动作

`tray.menu.items` 是 List/Label 插槽。菜单项声明自身的图标、标签、顺序和现有 Remote 业务动作，Host 不按插件名称或菜单 ID 分支。例如：

```json
{
  "id": "settings",
  "slot": "tray.menu.items",
  "kind": "list",
  "view": "label",
  "label": "设置",
  "icon": "settings",
  "order": 10,
  "action": {
    "serviceId": "mono.tray-desktop-service",
    "method": "openMainView",
    "params": { "key": "settings.page" },
    "after": "dismiss"
  }
}
```

动作目标必须是声明该槽的模块已经依赖的 Remote 服务；打开托盘时只列出启用、运行且具有调用权限的插件贡献（最多 16 项）。点击按插件 ID 和动作 ID 重新解析已验证的声明，使用插件自己的认证实例和 Remote 网关执行，界面不能替换目标方法、参数或借用其他权限。`after` 可选 `dismiss` 或 `show`，表示成功后隐藏菜单或显示主窗口。

可选 `action.visibleWhen` 包括 `serviceId`、`method`、`params`、`equals`（标量）。条件服务的提供方必须对该方法声明 `mono.tray-menu.visibility` 通用贡献，Host 只调用有权限且明确允许用于可见性判断的查询；结果与 `equals` 相同时显示。壁纸插件用自身状态查询决定开启/退出按钮，不再需要托盘知道壁纸插件身份。窗口尺寸由实际收到的菜单项数量更新，30 秒闲置释放机制不变。


### 启动样式与默认壁纸提供方

启动页使用 `startup.page`（single/page），所有已启用且授权的 Client 贡献统一排序：`order` 较小优先，缺省 100，同序按插件 ID。Mono 默认启动页声明 order=-100；保存的有效选择始终优先于默认。无可用已注册组件时回退到其它有效贡献或直接显示主界面，不绑定具体插件 ID。

能提供桌面壁纸模式的 Client 可声明 `wallpaper.mode`（single/label），同时声明并取得 `desktop.wallpaper.open` 权限及 `mono.wallpaper-host-service` 依赖。全局快捷键没有指定提供方时优先操作当前实际壁纸归属，否则按上述 order 规则选择默认；提供方直接调用只操作自身，真正打开/关闭仍由 Native Host 复核当前包版本、授权及 enabled 状态。
