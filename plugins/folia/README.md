# Folia 原版移植

状态：0.2.0 接入 Mono 整窗显示与真实播放控制；尚未移植完整 React 页面、真实曲库封面墙与歌词。

## 整窗接入（0.2.0）

宿主现在使用独立 `mono.folia-layout` 布局插件提供根界面，桌面装配已用它替换 `mono.ui-layout`。默认布局不含 Folia 页面判断或隐藏导航的特殊 CSS。两个布局复用 `ui-layout/setup.ts` 提供布局、面板、桌面动作服务；Folia 自己决定渲染内容，不渲染默认导航和播放栏。外部 `org.mono.folia` 页面就绪后会被选为内容；尚未安装、禁用或页面失效时，Folia 显示安装提示及管理入口。

该集成需要重新运行更新后的 Mono，涉及 Rust 内置清单注册，单独热更新页面包不足以切换布局。恢复默认布局时，在 `src/plugin-host/boot/profiles/desktop.json` 中启用 `mono.ui-layout`、停用 `mono.folia-layout`（先将后者设为 optional）；两个条目都要保留，不要同时启用两个根布局提供者。

新的浮动控件经 API 2 `mono.playback-host-service` 的 state 事件同步播放状态，可调用上一曲、下一曲、播放/暂停。需要授予清单中的播放读写及服务调用权限。代码不创建新的音频实例。宿主连接失败会在页面显示错误。此链路已构建，尚未完成真实桌面安装验收。

## 查看本轮效果

安装 `org.mono.folia-0.2.0.mono-plugin` 后打开插件页面，或在本机静态服务器中打开 `dist/index.html`。

构建：`node plugins/folia/build.mjs`。打包：`node scripts/pack-plugin.mjs plugins/folia/dist plugins/folia/org.mono.folia-0.2.0.mono-plugin`（输出已存在时需另取文件名）。

原版墙面和玻璃面板 CSS 直接保留在 `ui/upstream/`；页面结构暂由独立 DOM 适配层提供。占位封面来自上游资源。当前可预览面板开关、透光档位、叠色、明暗、布局密度、搜索占位卡片及封面详情，独立浏览器中不调用真实播放；安装后经宿主权限连接播放接口。不是原版 React 页面已完成移植。

## 已确认的范围

保留 Folia 原版封面墙页面、透明浮动面板和歌词动画。曲库、歌曲解析、播放队列、播放控制使用 Mono 的能力。不是 CSS 主题，也不启动第二个播放器。

## 上游来源

- 仓库：https://github.com/chthollyphile/folia-major
- 下载入口：https://codeload.github.com/chthollyphile/folia-major/zip/refs/heads/main
- 本次归档 package.json 版本：0.7.25
- 归档 SHA-256：`9a4f17fd924942ce3407e6e9005dc3cccfd929578b395e820b551eda3041a91d`
- 本地调研源码：`.reference/folia/upstream/`
- 本地归档：`.reference/folia/upstream-main.zip`
- 上游许可：AGPL-3.0；移植文件应保留上游许可证及来源声明。

main 是可变分支，以上摘要标识本次实际检查的归档，不将 package.json 版本冒充提交号。

## 适配边界

上游是 React 应用，Mono 主界面是 Vue。优先在 API 2 隔离页面内构建独立 React 资源，保留上游视觉组件，避免把 React 依赖加入 Mono 主入口。

| 功能 | 上游入口 | Mono 接入方向 |
| --- | --- | --- |
| 首页 | `src/components/app/Home.tsx`、`src/library/` | 将宿主曲库、歌单、收藏转换为上游首页模型 |
| 歌词 | `src/components/visualizer/VisualizerRenderer.tsx` | 将宿主歌词转换为 `Line[]`，同步播放时钟与行索引 |
| 视觉输入 | `src/components/visualizer/definition.ts` | 封面、曲名、歌手、时长、播放状态及音频分析数据 |
| 播放 | 上游播放端口 | API 2 `mono.playback-host-service` 服务；不创建第二个 audio 播放链路 |
| 页面生命周期 | React root | 页面关闭或插件停用时卸载 root、订阅、动画及远程服务句柄 |

当前外部页面支持安装包、隔离 iframe 和 MessagePort；旧 `plugin.json` API 1 歌词包不适用于本次开发。宿主内部的歌词注册表不能当作第三方已开放的安装接口。

## 执行和验收

1. 建立独立构建、API 2 manifest、来源说明与许可文件；验证生成包通过宿主安装校验。
2. 接入曲库和播放服务，绑定原版首页模型；验证真实曲库封面展示、打开集合和点歌。
3. 接入原版歌词渲染器和时钟；验证切歌、暂停、跳转、逐字歌词和无歌词状态。
4. 接入原版透明面板与主题设置；验证面板操作确实修改 Mono 播放状态。
5. 验证关闭页面、禁用、重新打开及歌曲快速切换；确认无重复播放、残留动画或旧歌词覆盖。
6. 在实际 Tauri/WebView2 内验收视觉与交互后交付 `.mono-plugin`。独立浏览器预览不能替代安装验收。

本目录目前仅记录已核对的移植边界，不包含原版功能已经接通的声明。
