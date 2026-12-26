# Mono Player

Mono Player 是一个本地音乐播放器，提供 Tauri 桌面端和本机 Web 端。界面使用 Vue 3、TypeScript 和 Cordis。Rust 宿主管理 SQLite 曲库、音频播放、下载、设置和插件，两种界面通过各自的连接方式使用同一套宿主服务。

## 功能

- 扫描和监视本地音乐文件夹，读取歌曲标签与封面，按曲库、最近添加、最近播放、收藏和歌单浏览。
- 播放本地文件和在线音源，管理播放队列、音量、倍速和音频输出设备。
- 从本地文件、在线来源和插件获取歌词，支持逐字显示、可切换的歌词布局和背景，以及桌面歌词。
- 管理下载、主题和插件。桌面端支持托盘、系统媒体控制，以及在「设置 → 系统」中检查主程序更新。

## 本地开发

准备 Node.js 20 或更高版本、Rust 和 Tauri 所需的系统依赖。以下桌面和 Web 开发命令使用 Windows PowerShell 启动脚本。

```bash
npm ci
```

| 命令 | 用途 |
| --- | --- |
| `npm run tauri:dev` | 启动 Rust 宿主和 Tauri 桌面窗口。 |
| `npm run cli:build -- --debug` | 独立编译轻量 CLI，并将 EXE 放到主程序的 debug 输出目录。 |
| `npm run web:dev` | 启动 Vite 和 Rust Web 宿主，在浏览器中操作本机播放器。 |
| `npm run dev` | 单独启动 Vite，用于前端界面开发。完整的播放、曲库和插件功能需要宿主连接。 |

Web 开发入口为 [http://127.0.0.1:1420/](http://127.0.0.1:1420/)。终端显示 Vite 就绪后，还要等 Rust Web 宿主启动。浏览器负责操作界面，声音从宿主机器的音频设备输出。

## 项目结构

| 路径 | 职责 |
| --- | --- |
| `src/mono-web/src/bootstrap/`、`src/App.vue` | 前端入口装配和根界面。 |
| `src/mono-web/src/plugins/` | 内置界面和功能插件，包括曲库、播放、歌词、设置及界面插槽。 |
| `src/mono-web/src/plugin-host/`、`src/mono-web/src/platform/` | 前端插件宿主，以及与桌面或 Web 环境交互的适配代码。 |
| `src/mono-host/src/plugin_host/` | Rust 宿主服务、插件生命周期、权限与 Web 连接。 |
| `src/mono-host/src/workers/`、`src/mono-host/src/command_gateway/` | 过渡阶段的宿主 worker、无界面入口及 CLI 服务端。 |
| `src/mono-host/` | 已独立出的无 Tauri 宿主模型、路径、生命周期和契约校验。 |
| `src/mono-cli/` | 独立 CLI 客户端和共用命名管道协议。 |
| `packages/plugin-contracts/` | 插件与宿主共享的类型和接口契约。 |
| `examples/client-ui/`、`scripts/` | Client 插件示例及开发、构建和打包工具。 |

## 插件开发

插件以 `package.json` 为声明入口。用 `mono.plugin` 描述插件及其模块，用 `mono.client.inject` 声明 Client 的 Cordis 依赖，用 `mono.client.hostRequires` 和 `mono.host.requires` 声明所需宿主服务。界面扩展通过插槽注册，宿主按权限开放 Remote 服务。

内置插件随 Mono 构建。第三方插件单独打成 `.mono-plugin`，通过插件管理安装。根目录的 `plugin/` 和 `plugins/` 用于本地插件文件，主程序可以在没有这两个目录的情况下构建。

- [插件 package.json 规范](docs/plugin-package-json.md)
- [内置宿主 Remote 服务](docs/builtin-remote-services.md)
- [Host JS 独立 HTTP 插件开发](docs/host-js-http-plugin-development.md)
- [音频转码服务](docs/audio-transcode-service.md)
- [插件界面插槽](docs/plugin-ui-slots.md)与[设置面板样式](docs/plugin-settings-panel-style.md)
- [音源与歌词插件开发](docs/music-lyrics-plugin.md)及[配套 Skill](skill/mono-music-source-skill.md)
- [Web 宿主开发](docs/web-host-development.md)与 [Mono CLI 开发](docs/mono-cli-development.md)
- [独立宿主与多端客户端开发方案](docs/mono-host-architecture-development.md)（目标架构）

### Client 插件开发示例

在仓库根目录构建两个示例开发包，输出目录应位于插件源码目录之外：

```bash
node scripts/build-client-examples.mjs .reference/client-examples
```

生成 `client-main.mono-plugin` 和 `client-peer.mono-plugin`。先在 Mono 的插件管理中安装主包，再安装依赖它的第二个包。主包演示侧栏入口、计数服务和歌词渲染，第二个包演示如何依赖主包的服务。只给你信任的代码授予 `runtime.ui.execute`，该权限允许 Client 代码在 Mono 主界面运行。详见 [Client 示例说明](examples/client-ui/README.md)。

已有可打包插件目录时，可以用下面的命令生成安装包：

```bash
npm run plugins:rebuild:pack -- <插件目录> <输出文件.mono-plugin>
```


## 构建和发布

```bash
npm run plugins:deps:check
npm run build
cargo check --manifest-path src/mono-desktop/Cargo.toml
```

构建 Windows x64 NSIS 安装包：

```bash
npm run tauri:build -- --config src/mono-desktop/tauri.windows.conf.json --bundles nsis --ci
```

面向自动更新的发布需要配置本地签名密钥。GitHub Release 的发布附件为主程序安装包、同名签名文件和 `latest.json`，第三方插件包独立分发。配置和发布步骤见[主程序更新](docs/app-update.md)。
