# Mono 宿主与客户端独立化开发文档

> 状态：A–D 四阶段主体改造及 Windows 隔离端到端验收已通过。构建与测试只使用一次性数据目录和合成静音 WAV；不安装、不发布，不修改实际用户曲库。

### 当前实施及验收结果

- `mono-host.exe` 是唯一独立 Rust 业务宿主，持有数据库、真实播放/下载/曲库、Remote Registry、权限、QuickJS、worker、缓存和音频转码。宿主不依赖 Tauri、Wry 或 WebView。
- `mono-player.exe` 是纯 Tauri 桌面载体，持有窗口、托盘、系统快捷键、原生文件选择和桌面壁纸操作；业务通过共享 Named Pipe 请求宿主。`mono-player.exe --headless` 仅启动同目录独立 `mono-host.exe`，不建立窗口或 WebView。
- `mono-cli.exe` 是独立命令客户端（约 1.0 MiB），本地协议由 `mono-host/contracts/ipc`（独立 Rust crate `mono-ipc-protocol`） 定义。CLI 在自身进程解析参数并组合业务请求；`local_ipc` 是 CLI 与桌面共用的实际监听器，只负责通信和身份绑定。CLI 发送与 Mono 相同的 Remote 请求，Host 原有 Remote Gateway 统一校验权限并分派服务，不再有 CLI 专用命令网关。
- `mono-web` 是唯一 Vue/Cordis Client 源码及构建资产。宿主所有权威 Remote JSON/Schema 在 `mono-host/contracts`；共享 TS 类型和 Remote 客户端在 `mono-web/contracts`；桌面专属 TS 在 `mono-desktop/client`；构建校验脚本在 `tools/plugin-contracts`。Host 只保留 Rust 及 QuickJS 运行必需的 JS。
- 默认不监听 Web HTTP，显式 `mono-cli web start [--port PORT] [--open]` 启动现有 Web 组件；`mono-cli web stop` 撤销 Web 实例与会话、关闭相应端口，后端播放继续运行，`mono-cli web status` 查询状态。`MONO_WEB_ENABLED=1` 仍支持显式启动配置。
- 已通过实际 Release 无界面测试：默认无 TCP 监听；显式 Web 可服务生产前端且未授权 API 返回 403；无可见或隐藏顶层窗口（枚举结果为空）、无 WebView2、重复启动同 PID、正常停止。
- 已通过真实 Desktop WebView 回归：CLI 播放两分钟静音时打开 Desktop，Vue 页面显示当前曲名和时间；宿主 PID 不变，原播放继续，CLI 暂停/恢复有效。反向 Desktop 先启动，CLI 复用已有 PID；在 Desktop 与 CLI 同时连接时，Web 开关不影响当前播放。实际点击默认退出桌面窗口的按钮后，宿主和桌面均关闭，CLI 的关闭竞态已修复。
- 已通过在线 Web 回归：令牌交换、Cookie/CSRF、WebSocket、浏览器 profile/bootstrap 真实通过；保持同一播放 PID，在线停止释放 TCP 端口，可再次启动相同端口。
- Rust 常规宿主测试 25 项、指定真实 Release HTTP worker 和本地小爱/MCP 包契约的额外 3 项、CLI 3 项全部通过；前端 `vue-tsc`、Vite 生产构建及开发服务器、134 个内置及 23 个外部插件清单、独立打包器 `cargo check` 均通过。`npm run tauri:build -- --no-bundle` 成功构建正式 Release 与两个 sidecar，随后用产物重复以上隔离验收。旧版安装迁移的历史夹具缺少旧包时不计入通过。实体小爱音箱、实际用户曲库和真实壁纸项目未参与自动化测试。仅构建本地 EXE/sidecar，未制作签名安装包、未安装、未发布。

## 1. 最终架构

Mono 只允许一个独立的后端宿主持有业务状态。桌面、Web、CLI 都连接这个宿主。

```text
                   mono-host
             独立 Rust 业务宿主
        ┌───────────────────────────┐
        │ Mono Gateway              │
        │ Remote Service Registry   │
        │ 播放 / 曲库 / 下载 / 插件   │
        │ SQLite / QuickJS / Worker  │
        └───────────┬───────────────┘
                    │
           ┌────────┴────────┐
       Named Pipe        HTTP / WebSocket
           │             （启用 Web 才监听）
      ┌────┴────┐            │
  mono-desktop mono-cli   浏览器
      │                      │
      └──── 相同的 Vue / Cordis ┘
                  mono-web
```

核心原则：

1. 后端独立运行，与 Tauri 窗口和 Vue 前端无关；业务只实现一次。
2. 桌面和 Web 使用**同一份 Vue、Cordis Client 及 UI 插件代码**，不分别维护两套界面。
3. CLI 是独立的轻量正式客户端，不包含播放、曲库、SQLite、QuickJS 或 Tauri。
4. 三端均通过同一个 Mono 网关调用 Remote 服务，保留现有身份、权限、服务注册和插件生命周期。
5. 本地通信与 Web 网络监听按需启用：桌面或 CLI 启动宿主不等于开启 Web 服务。
6. 独立宿主不等于强制常驻；退出桌面端仍可同时停止后端。

## 2. 项目目录

采用 `src/` 作为外层源码目录，四个工程同级。各工程拥有自己的构建配置、代码与公开接口。

```text
mono/
├── src/
│   ├── mono-host/
│   │   ├── Cargo.toml
│   │   ├── src/            # Rust 宿主、网关、服务与后台插件
│   │   └── contracts/      # 权威 Remote JSON、Schema、WIT、IPC 协议 crate
│   ├── mono-desktop/
│   │   ├── Cargo.toml
│   │   ├── tauri.conf.json
│   │   ├── src/            # Tauri 窗口、托盘、桌面本地 IPC 桥
│   │   └── client/         # 桌面独有的前端能力适配与 TS 契约
│   ├── mono-web/
│   │   ├── package.json
│   │   ├── vite.config.ts
│   │   ├── tsconfig.json
│   │   ├── contracts/      # 共用 Client TS 类型与 Remote 客户端
│   │   └── src/
│   │       ├── App.vue
│   │       ├── bootstrap/  # 共用 Vue / Cordis 装配
│   │       ├── plugins/    # 共用 Client 插件、插槽和页面
│   │       ├── components/ # 共用 UI 组件
│   │       └── platform/   # 前端平台抽象、浏览器 HTTP/WS 连接
│   └── mono-cli/
│       ├── Cargo.toml
│       ├── src/            # 命令解析、连接、启动管理、输出
│       └── profiles/       # CLI 服务配置
├── plugins/                # 现有第三方插件开发与本地包
├── tools/                  # 现有开发工具，例如 plugin-pack
├── docs/
└── data/                   # 用户运行数据，仍排除于源码和 Git
```

这里的 `mono-web` 不是另一套 Web 业务后端，而是共用前端工程。Desktop 使用它构建出的同一份 Vue 页面，同时提供 Tauri 平台适配器；浏览器使用 HTTP/WS 平台适配器。

- `mono-host` 按实际服务所有者保存并导出契约，不再把所有接口随意堆在根目录的通用 `packages/` 下。
- `mono-desktop` 只实现桌面专属能力，不复制 `App.vue`、Client 插件、主题或服务实现。
- `mono-cli` 与另外三个工程同级，不放在开发工具目录。
- 各包通过清晰的公开入口引用对方的契约和必要能力；一个契约只有一个所有者和一份定义。

### 2.1 现有目录的迁移对应关系

| 已有路径 | 目标路径 / 职责 |
| --- | --- |
| `src/App.vue`、`src/bootstrap`、`src/plugins`、`src/components` 等 | 迁入 `src/mono-web/src/`，仍只有一套 Vue 源码 |
| `src/platform/host` 等连接适配器 | 按能力所有者归入 mono-web 与 mono-desktop |
| `src-tauri/src/plugin_host`、播放、数据库、worker 等 | 迁入 mono-host 的业务模块 |
| `src-tauri/src/desktop_application`、窗口、托盘、Tauri 原生集成 | 迁入 mono-desktop |
| `src-tauri/src/cli` | 全部 CLI 命令和组合逻辑迁入 mono-cli；Host 只保留通用 IPC 与 Remote 授权 |
| `packages/plugin-contracts` | 按契约所有者分配到对应工程的公开契约入口 |

根目录当前已有 `src/` 和 `src-tauri/`。因此不能直接把新工程覆盖到现有目录或只修改路径名称。迁移时先建立并验证明确的子目录和构建配置，再移动现有文件；确认新入口通过后删除旧的重复目录和启动路径。

Vite 入口、TypeScript include/alias、Tauri frontendDist、Cargo manifest/构建资源、插件构建扫描和开发脚本必须随目录迁移同步更新，避免 Vite 扫描 Rust target、运行 data 和临时包目录。原有开发命令作为用户入口应指向新的真实工程。

## 3. 可执行入口与启动模式

保留产品入口 `mono-player.exe`，根据启动参数启动纯桌面载体或独立 Native Host：

| 命令 / 程序 | 职责 |
| --- | --- |
| `mono-player.exe` | 桌面客户端入口，连接宿主并显示共用 Vue 界面 |
| `mono-player.exe --headless` | 启动同目录的独立 `mono-host.exe` 后退出，不创建 Tauri 窗口、WebView 或 Client 插件 |
| `mono-host.exe` | 实际独立业务宿主及原生 worker 程序，不链接 Tauri |
| `mono-cli.exe` | 独立的命令行客户端，仅包含命令与 IPC 能力 |

`mono-host` 必须能作为 Rust 工程独立构建、运行和测试，不依赖 Tauri。产品入口负责分派角色；只有独立的 `mono-host.exe` 能创建业务宿主。

### 3.1 桌面端

```text
启动桌面端
  → 检查本机宿主
  → 不存在则启动同目录 mono-host.exe --headless
  → 等待宿主就绪
  → 连接 Named Pipe / 本地 IPC
  → Tauri WebView 加载 mono-web 的同一份构建页面
```

桌面 WebView 通过自己的 Tauri 平台适配器向独立宿主转发现有 HostClient 请求。它直接加载构建后的本地前端资源，在生产模式下不需要 HTTP 监听端口；开发模式仍可使用同一个 Vite 开发服务器，但那不是 Mono Web 业务服务。

### 3.2 CLI

```text
mono-cli start
  → 检查 Named Pipe
  ├─ 宿主已运行：返回现有宿主状态
  └─ 宿主未运行：启动 mono-player.exe --headless
                  等待宿主就绪后返回
```

| 命令 | 规则 |
| --- | --- |
| `mono-cli start` | 显式启动或连接宿主 |
| `mono-cli start --profile all` | 不运行时按指定方案启动；运行时只返回实际方案，不擅自切换 |
| `mono-cli start --foreground` | 前台启动无界面宿主，用于调试 |
| `mono-cli status` | 查询状态，不自动启动 |
| `mono-cli play ...`、`next`、`songs ...` | 调用现有宿主；没运行则提示先执行 `mono-cli start` |
| `mono-cli stop` | 请求正常关闭共享宿主 |
| `mono-cli restart` | 明确停止再启动，等待就绪 |
| `mono-cli --help / --version` | 本地执行，不需要宿主 |

CLI 只在显式 start/restart 时允许启动宿主；普通业务命令不隐式启动。定位同一产品发行目录中的 `mono-player.exe`，使用后台无窗口启动方式，不从任意 PATH 启动同名程序。

### 3.3 Web 端

启用现有 Web 服务时，宿主启用 HTTP/WebSocket 并提供 mono-web 的同一套前端构建资源（开发时仍由 Vite 提供页面）。浏览器与宿主建立经过认证的会话，通过现有 Web 连接调用网关。

开启或关闭 Web 服务不需要重新初始化播放、曲库、QuickJS 或其他后台插件。

## 4. 按需启动通信服务

| 启动情况 | 本机 Named Pipe | Web HTTP / WebSocket |
| --- | --- | --- |
| 桌面启动 | 开启 | 默认关闭 |
| `mono-cli start` | 开启 | 默认关闭 |
| 用户显式启用 Web 服务 | 保持开启 | 开启 |
| 用户关闭 Web 服务 | 保持开启 | 释放 Web 端口、结束相应会话 |
| 宿主退出 | 关闭 | 关闭 |

桌面本地 IPC 与 CLI 共用同一个 Named Pipe 服务端。WebView 内部到桌面壳的 Tauri IPC 只是本地代理的一段，不再重复实现一个业务网关。

Web 继续使用现有 `mono.http-server`、`mono.web-connection` 等宿主能力和 Axum HTTP/WS 路由。通用 HTTP 插件始终登记，但 Web 的 HTTP/WS 监听仅在 Web 明确启用时创建；关闭后只释放 Web 监听，不影响第三方 HTTP worker。

注意：Web 服务监听与小爱、MCP 等 Host JS 插件各自管理的独立 HTTP 监听不同。关闭 Web 服务不应停止已启用业务插件自己的监听。

## 5. 保留现有 Remote 网关

```text
客户端
  → 本地 IPC 或 HTTP/WS 传输
  → mono.gateway-host-service
  → 现有 Remote 服务注册表
  → 调用授权、参数验证、服务分派
  → 现有业务 Service
  → 响应或事件
```

- Client 继续使用 `ctx.remote.$mount`、Remote 方法及订阅。
- Host JS 继续通过 `services.call` 等现有宿主请求调用服务。
- CLI 使用固定 `mono.cli` 身份直接调用既有 Remote 业务服务，不直接绕过网关读取 SQLite 或改写播放器状态。
- 保留服务 ID、Remote 描述符、依赖声明、私有服务约束、用户批准权限、请求 ID、超时、取消、事件订阅以及插件实例/版本的 handle 生命周期。
- 浏览器继续采用现有身份、会话和来源校验；本地 Named Pipe 保留当前用户 SID 访问限制。桌面代理不能虚构窗体、插件、文件选择或其他访问授权。
- 三个客户端不存在三套播放、曲库和插件业务 API。

现有契约见 [Remote 客户端契约](../src/mono-web/contracts/src/remote-client.ts)、[网关契约](../src/mono-web/contracts/src/gateway.ts) 和 [内置 Remote 服务手册](builtin-remote-services.md)。迁移时按能力所有者放入对应工程并从明确入口导出，不改变协议含义。

## 6. Rust 宿主从 Tauri 独立

如今多项业务服务仍通过 `tauri::AppHandle` 与 `app.state::<...>()` 取得状态、路径或发布事件，独立 CLI 也通过 Tauri 启动了无窗口宿主。无窗口不等于不依赖 Tauri。

目标状态由独立宿主直接拥有：

```rust
// 架构示意；继续使用现有状态与服务类型，不另建业务实现。
struct MonoHost {
    host_state: HostState,
    playback: PlayerState,
    storage: Domains,
}
```

```rust
// 当前部分端点
fn handle_request(app: &tauri::AppHandle, request: Request) -> Result<Value>;

// 目标端点
fn handle_request(host: &MonoHost, request: Request) -> Result<Value>;
```

| 所属 | 能力 |
| --- | --- |
| mono-host | 播放、曲库、SQLite、下载、缓存、文件存储、音频输出、混音转码、QuickJS、子进程、插件启停及授权、网关、事件、异步运行时、运行路径 |
| mono-desktop | Tauri WebView、窗口、托盘、系统快捷键、桌面歌词窗口、原生文件选择对话框、桌面专属权限适配 |
| mono-web | 共用 Vue/Cordis Client 插件、页面和组件；依据平台能力调用宿主或桌面接口 |
| mono-cli | 命令解析、IPC、启动管理、结果呈现 |

宿主应接收明确的路径配置、Tokio 运行时和事件中心，不依赖 Tauri 状态容器或窗口上下文。原生文件选择由客户端提供真实用户交互，宿主继续检查现有文件授权。不得将 `AppHandle` 仅包装后改名，就声称实现了独立宿主。

现有 Rust 服务、QuickJS Host JS worker 和 `mono.subprocess` 保持功能。Mono 不重新内置 Node.js。

## 7. 单实例、状态与退出

宿主使用同一个数据目录和当前用户的本地连接地址，利用宿主锁、SQLite 独占锁以及 IPC 状态保证只有一份业务实例。

启动顺序：获得锁 → 打开数据库 → 初始化播放、下载、网关和后端插件 → 建立本地通信 → 报告 ready。失败应报告具体原因，并释放本次申请的锁、监听和子进程。

- 先 CLI 后桌面或先桌面后 CLI，均连接同一个宿主，不重置原有播放，不重新加载后端插件。
- 浏览器关闭、终端退出、前端页面卸载仅释放相应会话，不强制停止宿主。
- 桌面执行退出程序时，按现有关闭/托盘设置可以向宿主发出正常关停请求，同步关闭后台；不强制后台常驻。
- CLI 明确执行 stop 时停止共享宿主。其他客户端收到关闭或断开状态，不擅自启动另一个宿主。
- 新客户端连接时使用当前运行方案和服务能力，不能自行重启宿主或更换后端 profile。

关闭流程：停止接收新请求 → 按现有规则处理任务和保存播放状态 → 停止播放器、插件和子进程 → 释放事件订阅、HTTP/IPC → 关闭数据库与锁。不得以终止无关进程代替正常关停。

运行 data、模型和插件数据仍保存在用户目录，`/data/` 继续通过 `.gitignore`、`.taurignore` 与 dev watch 规则排除于源码、Git、打包和开发监听。只由独立宿主访问业务数据，客户端不创建第二份曲库。

### 统一业务返回与原生平台错误

`ApiResponse<T>` 由 Host Remote 网关负责生成，保留 `code`、`message`、`data` 业务返回结构。桌面壳只负责原生窗口、托盘等平台效果，内部使用 Rust `Result`；通过既有 Named Pipe 的 `PlatformResult` 把 `RemoteError { code, message, details }` 返回 Host。Host 保留错误的语义类别并使用既有 `ErrorCode.response_code()` 生成业务数字码（如参数无效 3、权限拒绝 5、冲突 7、服务不可用 9）。不再维护桌面端的重复 `ApiResponse` 或只返回错误字符串的旧协议。桌面握手协议已升为 3（结构化错误和托盘实际尺寸更新），Host 与 Desktop 须同步构建；CLI Remote API 版本和第三方服务合约不变。

### 桌面宿主归属与托盘生命周期

- 桌面启动独立 Host 时，内部启动参数携带 `--desktop-start <桌面 PID>`。Host 在初始化业务服务之前验证同目录的 `mono-player.exe` 身份，并持有 Windows 原生进程句柄；正常退出由 IPC shutdown 触发，桌面崩溃、开发模式 Ctrl+C 或退出通知丢失时由进程句柄触发相同的正常关闭流程。桌面隐藏到托盘不会触发关闭；CLI/Web 独立启动的 Host 不绑定桌面进程。
- 系统托盘只在启动期间注册原生图标；右键才创建既有 `mono.tray-menu` Client 和 WebView，失焦/关闭菜单时暂时隐藏，30 秒内重新打开复用并重新计时，空闲超时后关闭窗口并由现有窗口销毁通知释放 Client 实例及订阅。主界面、播放器及 Host 保持运行。Vue 入口按主界面、托盘、桌面歌词分别加载组件。

## 8. 开发阶段

建议先实现功能边界，再移动项目目录；不要同时重构所有业务功能。每阶段有可运行结果，通过测试后再继续。

### 阶段 A：统一无界面入口，精简 CLI

- 将当前 CLI 的完整无窗口宿主入口移到主程序的 `--headless` 参数，过渡期间允许宿主内部暂时保留 Tauri 基础设施，但不可初始化桌面窗口和前端。
- 拆出 mono-cli 客户端工程、通用 Remote 协议；宿主 IPC 复用已有 Remote Gateway，删除 CLI 专用业务分派及链接 `mono_player_lib` 的旧启动路径。
- 显式 start/restart 启动主程序的 headless 角色，普通命令仍要求宿主已就绪。
- 验证实际 Release CLI 的依赖树及体积：当前基线约 35.90 MiB；以新构建实测为准，不预设大小。

### 阶段 B：独立 Rust 后端

- 从 `src-tauri/src/application.rs` 和 `plugin_host/commands.rs` 提取宿主所有状态、生命周期和初始化流程。
- 将业务服务、Native Remote endpoint、后台插件、worker 和通信服务接入不依赖 Tauri 的宿主上下文。
- 分离所有桌面专属能力，完成 `mono-host` 无 Tauri 依赖的独立构建及播放、插件、网关功能验证。

### 阶段 C：共享前端与多端连接

- Desktop 变成仅负责 Tauri 客户端和本地 IPC 桥的应用；业务状态由独立宿主持有。
- Web 使用现有 Axum HTTP/WS，且只在显式启用时监听；CLI 使用同一宿主 Named Pipe。
- 连接新客户端不重复初始化后端；实现统一单实例与可控退出。
- 继续使用现有 Vue 源码与 Client 插件，桌面和浏览器共用构建产物，按平台注入相应连接。

### 阶段 D：整理到新 src 结构

- 将一份现有根 `src/` Vue 工程逐步迁入 `src/mono-web`。
- 将 Rust 后端与桌面壳分别迁入 `src/mono-host`、`src/mono-desktop`，CLI 放到 `src/mono-cli`。
- 调整构建路径、依赖导出、契约和插件扫描；验证新工程成功后移除旧的重复源码目录及入口。
- 最终保留四个同级工程和一份共用 Vue UI，不保留两套宿主或旧实现兼容分支。

## 9. 验收要求

| 场景 | 验收结果 |
| --- | --- |
| Desktop 冷启动 | 仅一个宿主，默认没有 Web HTTP 监听，桌面正常显示 Vue |
| CLI 冷启动 | `start` 启动无界面主程序；其它命令不自动启动 |
| Desktop 已运行再执行 CLI | 连接已有 Named Pipe，不重复启动宿主 |
| CLI 正在播放时打开 Desktop | 不间断播放、不重复打开曲库、不重复启动插件 |
| 启用及关闭 Web 服务 | HTTP/WS 端口按需监听/释放，本地 IPC 与播放不受影响 |
| Desktop 与 Web 构建 | 使用同一份 Vue/Client UI 源码及构建产物 |
| 三端调用等价服务 | Remote 契约、权限、状态和事件一致 |
| 主动退出并关闭后端 | 停止播放器、插件及 worker，释放 IPC、HTTP 和数据库锁 |
| Host 独立构建 | 核心 Rust 不链接 Tauri / Wry / WebView |
| CLI 独立 Release 构建 | 无完整宿主、QuickJS、Tauri、SQLite、音频解码依赖 |
| 新 src 目录迁移 | 从新位置可构建、开发、打包；不存在重复 Vue 或宿主源代码 |

保留并迁移已有 Rust、前端、IPC 和插件回归测试。使用隔离数据目录、合成音频和模拟插件验证，不操作开发者实际曲库和缓存。通过 Rust 单元测试、前端类型检查、全量插件清单检查以及桌面/Web/CLI 联动验证后再发行。

## 10. 实际入口与验收命令

- [Host 初始化](../src/mono-host/src/headless.rs)、[业务状态装配](../src/mono-host/src/application.rs)、[CoreState](../src/mono-host/src/plugin_host/core_state.rs)。
- [共享本机 IPC 监听器](../src/mono-host/src/local_ipc/mod.rs)、[Desktop 认证回调](../src/mono-host/src/local_ipc/desktop_session.rs)、[通用 Remote 身份适配](../src/mono-host/src/local_ipc/remote.rs)、[CLI 命令组合](../src/mono-cli/src/commands.rs)。
- [Desktop 页面载体](../src/mono-desktop/src/lib.rs)、[IPC 客户端](../src/mono-desktop/src/ipc/mod.rs)、[平台桥](../src/mono-desktop/src/platform.rs)。
- [Web HTTP/WS](../src/mono-host/src/plugin_host/web/)、[Client Vue](../src/mono-web/src/)、[共享 IPC 协议](../src/mono-host/contracts/ipc/)。

```powershell
npm run build
npm run host:build
npm run cli:build
npm run tauri:build -- --no-bundle
cargo test --offline --manifest-path src/mono-host/Cargo.toml --lib
cargo test --offline --manifest-path src/mono-cli/Cargo.toml
python scripts/test-mono-cli-headless.py
python scripts/test-mono-cli-headless.py --web
python scripts/test-mono-cli-headless.py --toggle-web
python scripts/test-mono-desktop-host.py
```

`npm run tauri:dev` 构建独立 debug Host 并运行 Desktop；Web 开发入口 `npm run web:dev` 使用共用 Vite。完整发行构建会先构建共用前端、独立 Host 与 CLI，再将两个 Rust sidecar 打入 Desktop 发行包。以上测试不触及真实用户数据。

## CLI 直接复用 Remote 服务

```text
mono-cli.exe
  └─ 在本进程解析 pause 等命令、构造 Remote 请求
     └─ Named Pipe (本机、当前 Windows 用户)
        └─ mono-host/local_ipc
           └─ 已有 Remote Gateway：固定 mono.cli 身份、声明依赖、权限、服务合同
              └─ mono.playback-host-service.pause()
                 └─ Rust 播放实现
```

CLI 发送的实际消息（长度前缀之后的 JSON）：

```json
{
  "apiVersion": 2,
  "requestId": "request-uuid",
  "method": "services.call",
  "params": {
    "serviceId": "mono.playback-host-service",
    "method": "pause",
    "params": {}
  }
}
```

- `src/mono-cli/src/command.rs`、`client.rs`、`commands.rs` 等管理 CLI 命令、参数和显示；`ipc/mod.rs` 直接发送 Remote 请求。不再把 CLI 命令枚举传入 Host。
- `src/mono-cli/package.json` 声明 CLI 的固定身份及服务依赖，`profiles/` 管理可选服务配置。Host 在 `plugin_host/profile/native.rs` 中装配服务并注册受信任调用者，不能由请求参数冒充其他插件。Host 的 `local_ipc/control.rs` 只处理进程状态、停止及 Web 监听生命周期。
- 曲库、播放、队列、歌单、收藏、音源、下载和歌词调用现有服务；位置移动/删除/保留当前曲目的原生队列操作由现有 `mono.playback-queue-host-service.editPositions()` 对授权调用者公开，未新增 CLI 私有服务。批量追加使用已有 `append({tracks})`。
- CLI 在线搜索的临时结果 ID 仅保留在 CLI 的有界、限时缓存，按 Host PID 隔离；实际查找、播放与下载仍由同一个 Host 服务执行。
- Desktop 保留已验证的双向本机通信、Web 保留 HTTP/WebSocket，不需重新实现业务处理。

### IPC 协议独立 crate

`src/mono-host/contracts/ipc` 是纯 Rust 库 `mono-ipc-protocol`；三端各自直接依赖它。Host 和 Desktop 的 Cargo 依赖树不再包括 `mono-cli`，桌面开发启动只编译 Host、Desktop 与通用协议库。CLI 的 `package.json` 是宿主注册固定客户端身份时读取的声明数据，并不是 Cargo 依赖，不会编译或启动 CLI。协议消息和连接地址保持不变。

### IPC 客户端与服务端归属

- `src/mono-cli/src/ipc/`：CLI 的请求连接、地址查找、结果接收，不处理业务。
- `src/mono-desktop/src/ipc/`：桌面端长连接、事件接收和宿主启动管理。
- `src/mono-host/src/local_ipc/`：本机监听、认证、Remote 转交及 Desktop 会话接收。Host 不编入 IPC 客户端连接实现。
- `src/mono-host/contracts/ipc/`：共用通信协议；Host 仅选择 `server` feature，CLI/Desktop 仅选择 `client` feature。消息格式、安全 ACL、连接地址及现有业务服务保持不变。
- Web 端保持浏览器连接：[HTTP/WebSocket 客户端](../src/mono-web/src/platform/host/web.ts)，[Host Web 服务端](../src/mono-host/src/plugin_host/web/)。Web 不依赖 Named Pipe 协议库，端口由既有设置或显式启动控制。

内置 IPC 服务端插件 ID 为 `mono.ipc-server`（Rust、Host 生命周期管理），统一监听 Desktop 与 CLI；旧 CLI 专用传输插件 ID 已退役。桌面开发脚本通过 `tauri.dev.conf.json` 文件路径传递配置，避免 Windows PowerShell 内联 JSON 转义错误。

### Windows 开发连接地址与启动顺序

Host、Desktop、CLI 使用共同协议库，从 Windows 数据目录的规范路径计算 Named Pipe 地址，避免开发模式中的正斜杠、反斜杠、长路径前缀造成不同哈希。Host 完成必须的原生服务组装后立即开启本机监听，第三方 Host JS 插件通过已有后台启动机制异步初始化，慢网络调用不阻塞桌面连接。开发构建若目标 EXE 与运行中的 Host 完全相同则直接复用；如果确实需要覆盖且文件被占用，提示正常关闭旧 Host，不强制杀进程。


### 原生窗口归属

Desktop 按窗口创建注册一次随机窗口身份（UUID、原生 label、scope）。主应用、桌面歌词、托盘和受限资源窗口经同一 IPC 注册；Client JavaScript 不得指定原生身份。Host 在生命周期表中为每个 Client 实例记录窗口 UUID，而不是按插件名称判断。销毁时仅撤销该 UUID 的实例、事件租约与已授权 Client 资源；重开相同 label 会得到新 UUID。浏览器 page session 与 Host 后台插件均独立。Desktop IPC 协议版本 5。

### 内置插件清单升级

Host 初始化数据库后，先从当前编译产物的 Client/Rust 插件目录统一刷新已经安装、且信任类型为 builtin 的对应清单与 revision，再读取并严格校验包目录。这个过程不解析旧清单作为当前运行协议，也不保留旧字段或旧接口；只保留独立的 enabled/disabled、data_version、用户配置和插件数据，移除已不属于新清单的授权，不额外为第三方授权或改动第三方安装记录。不存在的内置包仍由正常生命周期安装。

### Rust 内置插件装配统一

Host 启动时、Desktop/Web 的 Client profile 装配和辅助窗口均通过 `plugin_host/profile/native.rs::ensure()` 调用同一份编译期 Rust 提供方入口；同一运行中的 Host 插件实例直接复用。CLI profile 仍决定初始选取的入口，`mono.cli` 仅为本机调用者身份，`mono.ipc-server` 仍在服务就绪后启动通信。此次仅合并装配实现，不改变 Desktop/Web profile 的 Host 启停策略。


### Desktop 原生服务提供者

`mono-desktop/src/plugins/` 是真实 Desktop Rust 插件目录，包含 `window`、`tray`、`shortcut`，各自声明 `package.json`、`remote.json`、`policy.json` 和 Rust 实现。Desktop 在受信本地 IPC 会话建立时提交编译时清单，由 Host 验证和注册至原有 Remote Gateway。连接断开时，Host 撤销此连接的服务代际，旧句柄、事件和调用权限全部失效。`services.resolve` 的 `provider.carrier` 区分 `host` 和 `desktop`（双方的 `runtime` 仍为 `rust`）。

```
Desktop Client / 已授权 Host 插件
    → 原有 Mono Remote Gateway（身份、权限、schema）
        ├─ Host Rust / QuickJS 服务（播放、曲库、共享数据）
        └─ 双向 Named Pipe → Desktop Rust 服务（窗口、托盘、快捷键）
```

Desktop 内部窗口/托盘原生事件直接调用本地实现，无须经过 Host。窗口服务读共享设置由现有 Remote 统一授权，窗口控制决策在 Desktop。Host 仍提供桌面歌词的共享内容/时钟和歌词解析，不创建桌面窗口。托盘使用既有 `mono.plugin-actions-host-service` 查找并调用授权菜单贡献，显示/隐藏等动作由 Desktop 处理。快捷键由 `mono.shortcut-desktop-service` 保存绑定（独立 `desktop-shortcuts.json`，只接受包含 `enabled` 与 `bindings` 的对象格式）、解释动作元数据、注册系统热键与分派绑定；Host 只支持通用方法贡献目录和授权执行，不再运行旧快捷键后端。Client 本地动作由原窗口内的 Cordis 实例执行。

CLI/headless 和独立 Web 启动不注册任何 Desktop Rust 服务；Web 连接同一 Host 时也不获得 Desktop 原生能力。Web Profile 不加载窗口、桌面歌词和系统快捷键界面。无需再开启一个 HTTP 端口或建立另一套网关。


### 系统全局快捷键触发

Desktop 的快捷键插件支持单击、双击、长按（可持续触发）以及中键/后退/前进鼠标按钮，各自可选择软件内或全局。相同键盘组合只通过 Windows `RegisterHotKey` 注册一次，再由 Desktop 手势状态机判断：单击松开时执行；如果同一组合配置双击，等待 250ms 确认；长按 500ms 触发，可每 100ms 持续触发至松开。长按/双击消费本轮单击，避免重复播放动作。全局键盘仍要求至少一个修饰键；全局鼠标只匹配用户启用的指定按钮和修饰键。禁用、移除或退出时解除系统注册/鼠标钩子，不监听或保存其他输入。全局触发不依赖 Host 特判，不新增服务或网关。

快捷键面板本身公开 Client 方法 `mono.shortcuts.panel.open()`，并声明 `open-shortcut-panel` 动作贡献。设置按钮与快捷键复用同一个 `shell.settings-overlays` 面板实例；全局快捷键在 Desktop 非前台时先经已有 `mono.tray-desktop-service.openMainView()` 唤起主窗口。没有默认占用任何组合键，用户自行绑定。
