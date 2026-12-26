# Mono Web 与桌面共用宿主开发文档

> 本文保留当前实现与既有命令/连接参考。独立宿主、轻量 CLI 和三端统一启动退出的后续迁移，以 [独立宿主与多端客户端开发方案](mono-host-architecture-development.md) 为准。新方案尚待实施。

本文重新定义 Web 开发方案及执行顺序，替代本文件此前混合的方案、阶段表和逐轮补充记录。本文是开发要求，不代表现有代码已经满足要求。

## 1. 目标与范围

实现一个 Rust 业务宿主、两种独立界面入口。桌面和浏览器复用数据库、播放器、插件、权限和 Remote 服务。

- `npm run tauri:dev`：启动共用宿主和桌面界面。
- `npm run web:dev`：启动共用宿主、Web 服务、开发前端和浏览器；不创建桌面窗口、托盘、桌面歌词窗口，不自动装配桌面界面插件树。
- 生产 Web 模式由宿主直接提供构建后的页面，不依赖 Vite。
- 第一阶段仅提供本机回环访问，控制宿主机器的播放器，声音从宿主音频设备输出。
- 本阶段不做公网部署、多用户角色系统、浏览器独立播放器或另一套业务 API。
- 本阶段允许 Rust 内部暂时保留 Tauri `AppHandle`；无桌面界面不等于已完全去除 Tauri 依赖。

## 2. 架构与不可变约束

```text
共用 Rust 宿主
  ├─ 数据库、插件生命周期、权限、播放器、Remote 服务注册表
  ├─ 桌面装配 → Tauri 通道 → 桌面界面
  └─ Web 装配 → HTTP / WebSocket → 浏览器界面

两种界面业务 → mono.gateway-host-service → 同一组 Remote 服务
```

1. 业务只有一份，不复制曲库、播放、歌词、设置或插件管理实现。
2. 现有业务方法、入参和返回对象保持一致。
3. 网络传输使用现有 HostClient、HostRequest、Remote 事件契约，不能把 Tauri 命令直接开放成网络接口。
4. 浏览器调用必须携带服务端绑定的真实页面身份，禁止伪造 `main` 窗口。
5. 插件声明、依赖、实际资源和启停必须对应，不能仅安装声明就标记运行中。
6. 入口文件仅负责选择装配和注册，不堆放业务初始化、路由或生命周期实现。

## 3. 四个 Web 插件

| 插件 | 提供的内部能力 | 实际职责 | 不能承担 |
| --- | --- | --- | --- |
| `mono.web-startup` | 启动配置 | 读取、校验并提供监听和浏览器打开配置 | 监听、路由、业务执行 |
| `mono.http-server` | HTTP 监听和路由注册 | 创建监听；接收其他插件的 HTTP、WebSocket 注册；关闭监听 | 认证规则、曲库、播放 |
| `mono.web-connection` | 浏览器连接 | 注册认证、宿主控制、请求和事件入口；转交现有宿主操作 | 静态页面、第二套业务网关 |
| `mono.web-runtime` | 页面运行资源 | 注册主页面、前端模块、插件页面和资源入口；就绪后发布地址并打开浏览器 | 请求业务分发、播放状态管理 |

这些能力是内置宿主的装配依赖，不要求为每种内部能力再创建 Remote 业务接口。对外业务继续走已有网关。

依赖关系：启动配置 → Web 服务；浏览器连接依赖 Web 服务与启动配置；页面运行支持依赖 Web 服务、浏览器连接与启动配置。

## 4. 插件生命周期

启动顺序固定：

1. 提供有效配置。
2. 绑定监听地址，端口占用时明确失败，不换端口。
3. 连接插件注册认证、控制与事件入口。
4. 页面插件注册页面、模块和资源入口。
5. 必需入口都已可用后标记就绪，再发布地址并按配置打开浏览器。

插件状态必须反映实际效果：

- 配置失败不能创建监听。
- 监听注册失败不能显示 Web 服务运行中。
- 某一步失败，逆序回滚本次新建资源及实例；不得撤销之前存在的实例。
- 停止连接插件先拒绝新连接，再撤销它管理的请求、订阅和页面租约。
- 停止页面插件撤销它注册的页面及资源。
- 停止 Web 服务使依赖插件退出，并释放监听端口。
- 清理按具体实例和运行代进行，旧任务不能误停新实例。
- 打开浏览器失败只记录操作失败，不把正常运行的服务一起终止。

不支持热重启的环节必须明确返回不支持或要求重启；不能只重新创建“运行中”标记。

## 5. 共用宿主与启动入口

共用装配负责数据库、插件宿主、音频与下载工作进程及业务服务。桌面装配负责窗口和托盘。Web 装配仅按依赖挂载四个 Web 插件。

配置窗口列表必须在 Tauri 创建窗口之前清除，不能先创建后隐藏。Web 没有窗口时应保持后台服务运行，同时具有明确的服务退出和资源回收流程。

浏览器连接后才创建该页面自己的前端插件实例。多个页面共享业务提供者，但不能相互替换前端实例。

桌面实际运行验证由用户负责；开发者执行自动化检查及浏览器验证，不擅自启动用户桌面程序。

## 6. 认证和页面归属

只实现当前本机主界面需要的权限边界，不建立额外的用户、角色或账号管理系统。

- 宿主生成短期启动凭据，浏览器换取 HttpOnly、SameSite 会话 Cookie；成功后清除入口凭据。
- 凭据不写日志或长期前端存储。启动地址不把凭据作为普通查询参数传播。
- 校验精确 Host、Origin；写请求需要防跨站校验，WebSocket 升级同样认证。
- 每个标签页分配独立页面租约、插件实例和事件连接；Cookie 可以共享。
- 主页面会话通过宿主生成的启动凭据获得现有主界面管理能力，不允许请求参数自行指定权限。
- 第三方页面只通过已授权父页面的受限消息桥访问服务，不获得主会话 Cookie、管理凭据或任意控制入口。
- 每次操作仍检查插件修订、启用状态、实例归属和现有权限。登录不代替插件授权。
- 关闭标签页只清理该页面，不停止全局播放器和其他页面。

现有草稿中的管理权限字段应按本机主会话的实际用途核对，不扩展为角色系统。

## 7. 两类通信及统一返回

### 7.1 宿主控制

WebHostClient 实现现有 HostClient：启动、页面创建、ready、waiting、stop、stopped、request、cancel、事件监听、配置读取、配置恢复及重载。

逐项映射现有方法，不另造浏览器专用的歌曲对象。`desktop`、`tray` 启动范围在浏览器返回不支持。

平台入口选择桌面或 Web 适配器；浏览器失败不能回退到 Tauri。接口契约放 `packages/plugin-contracts`，组件不拼接接口地址。

### 7.2 业务通信

`request` 携带原有 HostRequest，经统一宿主操作转交已有 `mono.gateway-host-service`、Remote 注册表和业务提供者。禁止增加第二套搜索、播放、设置服务。

所有 JSON 业务响应只包一层：

```json
{"code":1,"message":"操作成功","data":null}
```

`code` 使用 [api-response.md](./api-response.md) 现有码表；`message` 是说明，`data` 是结果或详情。不新增 `ok`、`errorCode`，不嵌套另一层响应。原有分发结果在网络边界只转换一次。图片、脚本等字节资源与事件帧不包业务响应。

### 7.3 网络入口

沿用同源 `/api/mono`。认证、页面租约、宿主控制、事件和资源由各自负责的插件注册。HostClient 的具体路由映射集中在契约与适配器，不散落到业务组件。

开发时逐项核对现有路由草稿的入参、返回及权限；未实现的方法明确标记，不以返回空对象掩盖缺失。

重载复用现有 ReloadBridge 约定。允许通过它明确返回 `fullReload` 采用完整页面树重建；此时不得虚构事务 token，也不得声称实现了子树提交。该载体策略需在验收记录中明确说明。

## 8. 请求、事件和断线

- 使用现有 requestId、取消、超时和迟到资源释放机制。
- 浏览器中断等待时，也必须通知宿主取消；单独终止 fetch 不算完成。
- 先注册事件接收器，再激活订阅，复用现有 RemoteEventPush 和订阅序号规则。
- 服务端按已认证页面过滤实例与订阅；不能凭客户端传入的 session 任意监听。
- 心跳或连接关闭时撤销对应页面租约，清理请求、订阅和资源。
- 第一阶段断线后重新连接并创建新实例、读取快照、重新订阅，不实现断线事件回放，不复用失效句柄。
- 异步迟到的资源仍需释放，不能回填已销毁的页面。

## 9. 页面、插件和文件资源

页面运行插件复用已构建前端及现有插件清单，不把独立插件源码加入 Vite 根入口扫描。

插件资源只从已验证的安装包读取，检查修订、授权实例和包内路径；保留 iframe sandbox、来源检查及受限消息通道。

文件与图片继续走现有资源服务：桌面得到桌面地址，浏览器得到同源授权 HTTP 地址。授权地址使用不透明标识，并绑定页面、权限和生命周期；不能公开任意磁盘路径，也不能只做协议字符串替换。

必须逐项验收：封面字段、缩略图、原图、主题图、Mono Web 当前已接入的背景媒体、文件资源、插件入口和预览。保持原有业务字段。未接入的媒体类型不能作为本步阻塞条件；视频背景需先作为独立功能接入，再按对应功能验收。

缓存版本、原图重试和释放由资源服务处理。修改封面后地址应失效刷新；授权资源不可进入共享公共缓存。释放或撤权后资源不可继续读取。

## 10. 浏览器能力与诊断

浏览器原生拖动、最小化、穿透和位置操作不支持，应隐藏对应入口；全屏使用浏览器能力并遵守用户手势。

不在浏览器创建托盘或桌面歌词窗口。原生文件选择不直接暴露成远程窗口命令；文件导入需求需先区分浏览器文件与宿主文件。

能力由平台适配器提供，组件不自行判断 Tauri 或 Chromium，也不把已连接等同于有原生窗口能力。

界面区分：未连接宿主、未授权、前后端版本不匹配、插件加载失败和断线。仅连接成功且配置确有问题时显示恢复内置配置操作。

## 11. 开发与生产启动

- `npm run dev` 只启动 Vite，不能假装具备后端。
- `npm run web:dev` 启动后台 Web 宿主与 Vite，并打开授权浏览器页面；绝不调用桌面启动脚本。
- Vite 明确代理 HTTP 和 WebSocket，仍只从根 `index.html` 扫描依赖。
- 生产由 Web 宿主提供构建资源，不要求开发服务器。
- 默认监听 `127.0.0.1:17332`；配置在启动插件读取，业务代码不猜端口。
- 当前草稿的 `MONO_WEB_ENABLED`、`MONO_WEB_PORT`、`MONO_WEB_OPEN` 可作为本机启动输入，须统一读取和校验。

## 12. 代码组织与已有代码处理

| 职责 | 位置 |
| --- | --- |
| 共用业务初始化 | `src/mono-host/src/application.rs` |
| 桌面专用装配 | `src-tauri/src/desktop_application.rs` |
| 载体及入口装配 | `src-tauri/src/surface.rs`、`lib.rs` |
| 通用宿主操作 | `src/mono-host/src/plugin_host/host_operations.rs` 及按职责拆分的子模块 |
| 四个 Web 插件 | `src/mono-host/src/plugin_host/web/`，配置、监听、连接、页面运行分别实现 |
| 浏览器宿主适配 | `src/mono-web/src/platform/host/web.ts` |
| 浏览器窗口适配 | `src/mono-web/src/platform/window/web.ts` |
| 资源地址适配 | `src/mono-web/src/platform/resources.ts` |
| 共享契约 | `src/mono-web/contracts/src/` |

现有合格代码保留，重复和混合职责按本设计收拢。修复本次工作产生的孤立代码，不删除用户其他改动。命名和目录存在不能作为插件已完成的证据。

## 13. 14 步执行顺序与回写

严格按下表顺序执行。每步开始标记进行中，完成开发与自动化检查后立即回写，再进入下一步。不得跳步，不因已有代码而跳过核对。

桌面实际验证由用户执行，单独记为待用户验收；不会因此反复请求授权或把用户验收冒记通过。

| 步骤 | 开发内容 | 必须验证 | 新设计状态 |
| --- | --- | --- | --- |
| 1 | 核对共用宿主与两个独立入口，对应第 1、2、5、12 节 | Web 不创建窗口、托盘和桌面插件树；共用业务；来源归属拒绝 | 代码与自动化通过，桌面待用户验收 |
| 2 | 配置插件，对应第 3、4、11 节 | 配置独立提供；非法配置在监听前失败 | 代码与自动化通过 |
| 3 | 监听插件，对应第 3、4 节 | 路由注册、端口冲突、就绪时序、停止释放、失败回滚 | 代码与自动化通过 |
| 4 | 认证与连接插件，对应第 3、4、6 节 | 未认证、过期、错误来源、跨页面和越权请求被拒绝 | 代码与自动化通过 |
| 5 | 页面运行插件，对应第 3、4、9 节 | 资源入口真实可用后发布就绪；打开浏览器失败不杀服务 | 代码与自动化通过 |
| 6 | 宿主控制契约，对应第 7 节 | 各控制方法的参数、返回、权限和重载策略；单层响应 | 代码与自动化通过 |
| 7 | 浏览器适配与网关复用，对应第 2、7 节 | 不调用 Tauri；同一 HostClient；不复制业务服务 | 代码与自动化通过 |
| 8 | 请求取消与超时，对应第 8 节 | 宿主确实取消；迟到句柄释放；无跨页面取消 | 代码及专项自动化通过，真实浏览器回归留第 14 步 |
| 9 | 事件与断线，对应第 8 节 | 订阅先后顺序、标签页隔离、断线清理和重连快照 | 代码及专项自动化通过，完整浏览器回归留第 14 步 |
| 10 | 插件资源和页面隔离，对应第 9 节 | 第三方页面真实加载；包路径、修订和权限检查 | 专项自动化及 Chrome 已安装插件隔离页联调通过 |
| 11 | 图片及文件资源，对应第 9 节 | 图片/文件资源出口、高清原图、换封面刷新、释放撤权 | 代码、专项自动化及真实网页换封面刷新均通过用户验收；插件页面不重复验收（第 10 步已覆盖） |
| 12 | 浏览器能力与窗口，对应第 10 节 | 不支持入口隐藏，无意外原生窗口调用 | 代码与专项自动化通过 |
| 13 | 启动命令与连接诊断，对应第 10、11 节 | Web 独立启动、开发代理、生产资源和失败提示 | 代码与专项自动化检查通过 |
| 14 | 完整回归和交付，对应全文 | 真实浏览器业务、共享播放状态、资源清理；整理用户桌面验收 | Web 自动化回归及真实浏览器验收通过；桌面由用户验收 |

每一步追加以下实际记录，禁止只改状态：

```text
步骤及状态：
对应要求：
实际改动文件与行为：
验证命令及结果：
剩余缺口：
用户桌面验收项（如有）：
是否满足进入下一步条件：
```

## 14. 当前事实与完成标准

重设计前已有共用装配、配置、监听、认证和资源代码。曾验证：共用装配相关 Rust 95 项测试与前端 11 项测试通过；后续 Web 模块测试增至 13 项通过。这些是当时对应版本的历史检查，不能当作本次重设计已完成的证明。

重设计前的进度为第 1–3 步已有代码与自动化结果，第 4 步进行中；认证与连接插件真实生命周期、HTTP 边界验收以及后续完整业务仍未完成。重设计后从第 1 步顺序核对，保留可复用结果，但需要记录为什么仍满足新要求。

只有真实浏览器启动真实插件树、读取真实曲库与设置、控制共用宿主播放器、收到事件、加载图片与插件页面并正确回收资源，才满足 Web 完成标准。桌面实际结果单独依据用户反馈记录。

当前结论：开发未完成。本文重写不代表代码已按新设计重构，也不提高任何步骤的完成状态。

### 新设计第 1 步执行记录

- 步骤及状态：第 1 步代码与自动化检查通过；桌面实际结果待用户验收。
- 对应要求：第 1、2、5、12 节。
- 实际改动文件与行为：`application.rs` 集中两种载体的业务初始化与退出清理；`lib.rs` 仅选择装配并调用共用清理；`surface.rs` 显式声明桌面界面能力，Web 在创建窗口前清空配置并跳过桌面托盘装配；`examples/web_host.rs` 已使用独立 `run_web` 入口。
- 复用核对：桌面及 Web 使用同一 HostState、数据库域、播放器和业务分发；页面树仍由认证后的 bootstrap 创建，Web 入口不自行启动桌面页面树。可信来源和实例归属继续通过共用宿主操作验证。
- 验证命令及结果：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib`，107 通过、1 忽略；`node --test scripts/tests/host-client.test.mjs scripts/tests/window-platform.test.mjs`，11 通过。
- 剩余缺口：Web 插件实际装配及独立进程退出的端到端行为留在后续对应步骤验收，本条不宣称 Web 可用。
- 用户桌面验收项：桌面窗口、托盘、播放、插件启停及退出。
- 是否满足进入下一步条件：代码与自动化满足；按约定桌面验证交用户，可按顺序进入第 2 步。

### 新设计第 2 步执行记录

- 步骤及状态：配置插件职责核对及自动化检查通过。
- 对应要求：第 3、4、11 节；配置不承担监听、路由或业务分发。
- 实际改动文件与行为：`web/startup.rs` 新增配置提供入口，完整校验后注册唯一配置；`web/assembly.rs` 必须先获得已提供配置，再判断是否启用和创建监听，不再在绑定端口后才提供配置。重复提供明确失败，不静默覆盖依赖正在使用的配置。
- 已有代码复用依据：原配置读取与解析仍在配置插件内部；组件依赖检查继续读取宿主持有的配置，不接受客户端传入的启动设置。
- 验证命令及结果：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::startup`：3 项通过，覆盖回环地址、默认及显式端口、非法参数，以及打开浏览器与启用服务的独立性。
- 剩余缺口：实际监听、其生命周期和就绪发布仍在第 3–5 步核对，本步不声明四个插件全部完成。
- 用户桌面验收项：无新增桌面操作，未启动桌面程序。
- 是否满足进入下一步条件：配置提供顺序、职责与参数检查已落实，可以进入第 3 步监听插件核对。

### 新设计第 3 步执行记录

- 步骤及状态：监听插件代码与自动化核对通过。
- 对应要求：第 3、4 节，尤其禁止仅重新创建运行状态冒充重启。
- 实际改动文件与行为：`web/components.rs` 将真实装配使用的组件创建与配置重载使用的状态检查分离。重载只能确认现有运行实例；已经停止的组件明确返回服务不可用并要求重启，不重新生成无实际资源的运行状态。批量失败和正常撤销按依赖逆序清理。
- 已有代码复用依据：`web/server.rs` 已独立负责绑定和接收注册后的路由；监听成功注册后才标记就绪。生产与真实 HTTP 集成测试使用同一监听循环，停止及撤权后释放端口。
- 验证命令及结果：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`：14 项通过。其中监听、关闭、端口冲突及批量回滚/旧代隔离测试支撑本步；其他模块测试不算后续步骤完成证明。
- 剩余缺口：连接插件与页面插件的实际职责及独立启停继续按第 4、5 步处理，不把本步监听通过等同于其通过。
- 用户桌面验收项：本轮未启动桌面程序；原桌面结果继续由用户反馈。
- 是否满足进入下一步条件：监听实现、失败清理、状态和重启边界已核对，可以进入第 4 步。

### 新设计第 4 步执行记录（进行中）

- 对应要求：第 3、4、6 节。
- 实际改动文件与行为：`web/connection.rs` 将认证处理函数的状态收窄为会话与来源配置，复用生产处理函数运行真实 HTTP 边界测试，不依赖桌面窗口或模拟宿主身份。
- 验证命令及结果：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::connection`：3 项通过。新增真实监听测试覆盖无 Cookie 读取被拒绝、伪造 Origin 认证被拒绝、有效启动凭据换取 Cookie、错误 CSRF 拒绝和有效 CSRF 创建页面租约。
- 剩余缺口：跨会话控制的 HTTP 边界测试及连接插件独立停止、撤销所属页面的生命周期核对尚未完成。
- 用户桌面验收项：无，本轮未启动桌面程序。
- 是否满足进入下一步条件：不满足；仍在第 4 步，不进入第 5 步。

### 新设计第 4 步补充记录：停止与会话隔离

- 实际改动：`web/auth.rs` 增加连接停止状态；`web/connection.rs::close_all` 在枚举和清理页面前，先关闭认证接入并撤销现有页面租约，防止清理期间又创建新页面。
- 验证：新增两个有效宿主登录之间不能访问对方页面的检查；停止后既有登录、页面、新建页面和凭据兑换全部被拒绝，已持有的页面租约同步失效。
- 命令：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`，16 项通过。
- 剩余：以上跨会话检查是会话层测试，不能冒记为完整宿主 HTTP 控制越权集成测试；连接插件独立注册与停止的完整装配仍需核对。
- 状态：仍在第 4 步，尚不满足进入第 5 步条件；未启动桌面程序。

### 新设计第 4 步补充记录：HTTP 控制边界与注册时序

- `web/connection.rs`：将生产控制入口的会话、CSRF、管理能力及页面归属检查提取为共用校验，真实 HTTP 测试使用相同校验。验证伪造 Cookie、其他页面标识返回 403，合法页面可通过；测试只验证控制授权门禁，不冒充执行真实恢复配置操作。
- `web/components.rs`、`connection.rs`、`assembly.rs`：连接实例在认证、控制和事件路由完成注册前保持 Starting；注册成功后才进入 Running。注册失败回滚本批组件实例。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`：17 项通过。
- 当前仍未完成：连接组件独立停止不误停监听组件及页面插件的依赖级联行为尚需调整与集成验证。仍停留第 4 步，不进入第 5 步。

### 新设计第 4 步补充记录：独立停止边界

- `web/server.rs`：监听只绑定启动配置和监听插件的租约，不再因连接或页面插件单独停止就关闭底层端口。
- `web/connection.rs`：连接插件自行观察所属租约；撤销后停止会话接入、撤销页面并清理页面插件的依赖实例。`components.rs` 按明确插件标识获取实际运行代租约。
- 集成验证：运行真实 HTTP 监听，撤销连接租约并等待连接观察任务退出后，底层路由仍可返回内容；再撤销监听租约，监听正常退出。
- 命令与结果：Web 模块 18 项通过；补强真实监听断言后，`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::connection`，5 项通过。
- 剩余：连接停止与会话撤销、依赖页面实例清理的组合路径尚需集成验证，不能以独立观察任务和会话层测试替代。
- 状态：仍在第 4 步，不进入第 5 步；桌面实际程序未启动。

### 新设计第 4 步补充记录：停止、撤权与 HTTP 拒绝组合验证

- `web/connection.rs`：停止连接时在同一个会话锁内禁止接入并移出全部页面，随后释放会话锁再调度实例清理，避免分次枚举删除时留下页面登记。
- 组合测试使用生产的租约停止观察和会话移出操作：撤销连接租约后，两页租约失效、页面登记清空；底层 HTTP 仍运行，但持有原 Cookie 和 CSRF 的页面创建请求返回 403。
- 命令：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::connection`，6 项通过。
- 边界说明：本测试覆盖会话和页面租约撤销及真实 HTTP 拒绝，不等于带完整 HostState 的全部页面插件实例已清理验收。该实例清理组合检查仍待补齐。
- 状态：第 4 步继续进行中，未进入第 5 步；未启动桌面程序。

### 新设计第 4 步最终自动化记录

- `web/operations.rs`：实际清理入口复用 `retire_host`，操作真实 HostState 的页面、生命周期与可信 UI 注册表；清理失败不再静默忽略，按错误记录。实例清理按服务端页面所有者匹配。
- 新增 HostState 测试：创建两个页面的同名插件实例、一个桌面实例及一个后台实例；清理第一页后其业务权限和租约失效，第二页、桌面和后台实例仍可授权，重复清理不报错。
- 结合前轮真实 HTTP 认证拒绝与控制门禁、会话过期、停止撤销、底层监听保留和注册时序检查，第 4 步代码及自动化核对通过。
- 验证命令：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`；20 项全部通过。
- 验证边界：HostState 测试不加载真实第三方页面包，包内资源与 iframe 的端到端行为仍属于第 10 步；本条不代表整个 Web 功能完成。
- 用户桌面验收：本轮未启动桌面程序。
- 是否满足进入下一步条件：满足第 4 步代码与自动化要求，可按顺序进入第 5 步页面运行插件。

### 新设计第 5 步执行记录（进行中）

- 实际改动：`web/runtime.rs` 接管静态页面、插件页面和图片资源路由的装配，以及地址发布和浏览器打开行为；`assembly.rs` 仅调用各插件装配，不再自行打开浏览器；`connection.rs` 不再注册资源路由。
- 就绪：页面运行组件不再在声明安装时直接 Running；完成资源路由注册后才标记。生产入口缺失或为空时明确失败并回滚，不发布就绪地址。
- 浏览器打开：启动系统浏览器失败只记录不含凭据的错误，保持 Web 服务运行，不再向上返回错误导致整个宿主启动失败。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`，21 项通过；新增缺失/空页面入口拒绝检查。
- 剩余：开发资源的就绪确认、页面组件停止时实际撤销入口、系统浏览器打开失败的可控测试仍需补齐；本步未完成，不进入第 6 步。桌面程序未启动。

### 新设计第 5 步补充记录：入口撤销与打开失败

- `web/runtime.rs`：开发模式在注册前检查 Vite 首页可读取且非空，失败不发布就绪；生产继续检查构建入口。
- 页面、插件包和图片 HTTP 路由绑定本次页面运行插件租约。停止该运行代后，资源门禁返回 503；静态页面入口也检查所属运行代，而不因底层监听仍存在就继续提供页面。
- 系统浏览器打开调用提取为可控结果；失败记录提示，不向宿主启动链传播错误。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::runtime`，3 项通过，包含真实 HTTP 路由停止前 200、撤权后 503，以及入口缺失和打开失败检查。
- 剩余：开发资源预检的网络失败与错误响应专项验证、前端引用的构建资源完整性检查仍需补齐。本步继续进行中，不进入第 6 步。

### 新设计第 5 步最终自动化记录

- `web/runtime.rs`：开发预检要求 HTTP 成功、HTML 类型及非空首页；生产检查首页中 script/link 直接引用的包内资源存在，缺失则不注册就绪。该检查针对首页直接引用，不等同于浏览器执行全部动态导入的端到端验证。
- 新增本地真实 HTTP 预检测试：成功 HTML、500、错误内容类型、空响应及连接失败；新增首页引用资源缺失/齐全检查。
- 验证命令：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::runtime`，5 项通过，包含前轮运行代撤销 HTTP 入口与浏览器打开失败测试。
- 结合本步前轮职责拆分、注册后状态、地址发布和非致命打开失败处理，第 5 步代码及自动化检查通过。
- 用户桌面验证：未启动桌面程序。真实插件包及动态模块执行在第 10、14 步验收，不在本步冒记完成。
- 是否满足进入下一步条件：满足，可按顺序进入第 6 步宿主控制契约。

### 新设计第 6 步执行记录（进行中）

- `src/mono-host/contracts/src/web-host-operations.json`：集中声明现有控制操作、必需及可选参数类型；保持原 HostClient 与业务载荷，不新增第二套业务服务。
- `web/operations.rs`：分发前校验控制参数，拒绝未知操作、缺字段、错误类型、空标识和多余字段；HostRequest 内部继续使用既有宿主分发校验。
- `src/mono-web/src/platform/host/web.ts`：控制操作名称从同一契约推导，编译期限制不存在的路径名称。
- 验证：Rust `plugin_host::web::operations` 2 项通过；前端 `scripts/tests/web-host.test.mjs` 4 项通过，包含单层解包和错误详情保留。
- 剩余：逐方法输出及完整 HTTP 响应边界、重载策略和权限映射仍需核对；本步未完成，不进入第 7 步。

### 新设计第 6 步补充记录：客户端方法与响应边界

- `src/mono-web/src/platform/host/web.ts`：拒绝 HTTP 失败状态却声称 code=1 的矛盾响应；HTTP 403 等带业务错误时仍按原 code/message/data 保留说明与详情。
- `scripts/tests/web-host.test.mjs`：增加各控制方法路由/身份参数、成功 null、非 JSON 代理错误、HTTP 失败业务错误、矛盾响应和 fullReload 无伪造 token 的检查。
- 验证：`node --test scripts/tests/web-host.test.mjs`，7 项通过。
- 重载策略：浏览器通过现有 ReloadBridge 返回 fullReload，重建所属页面树；没有子树事务 token，因此提交/取消不存在事务明确报冲突，不冒充已实现子树提交。
- 剩余：后端成功/失败响应序列化及重载校验的专项测试仍需补齐；本步继续进行中，不进入第 7 步。

### 新设计第 6 步最终自动化记录

- `web/operations.rs`：重载实例参数要求完整 pluginId、instanceId、revision，拒绝错误类型、缺字段及非法修订；仍逐实例校验页面归属。
- `web/connection.rs`：直接读取生产响应函数生成的 HTTP 字节，验证成功空值、业务对象及权限错误详情。JSON 精确包含 code、message、data 三个字段；权限错误同时保留 HTTP 403，不重复包裹。
- 权限核对：控制操作在会话管理能力、CSRF 和页面归属门禁后执行；业务请求继续由现有宿主分发检查插件授权。原生启动诊断明确不支持。输出复用原 Activation、PageActivation、配置及业务结果，不另定义歌曲对象。
- 重载核对：浏览器使用现有 fullReload 结果，不创建事务 token；无事务提交和取消返回冲突。前端保留该结果并执行原有完整页面树重建路径。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`：28 项通过；前轮 WebHostClient 测试 7 项通过；本轮 `npx vue-tsc --noEmit` 通过（工具发出监听器数量警告，无类型错误）。
- 状态：第 6 步代码及自动化核对通过，可顺序进入第 7 步；真实页面重载与浏览器业务回归仍按后续步骤验收。

### 第 6 步修订一致性补正

- 发现缺口：此前只检查重载修订格式，未比较实际实例修订。先补此项，再进入第 7 步。
- 修改 `web/operations.rs`：在页面归属校验后，通过宿主 lifecycle 读取有效实例，比较实际 revision；不一致返回 CONFLICT。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::operations`，4 项通过；包括格式合法但实际过期的修订被拒绝。
- 本补正已通过；此前第 6 步完成结论以补正后的实现为准。

### 新设计第 7 步执行记录（进行中）

- 核对：平台入口按载体选 DesktopHostClient/WebHostClient；插件运行时继续使用同一个连接层，mono.gateway-host-service 服务复用原实现，没有新增 Web 专用曲库、播放或设置网关。
- 修改：将原有通用连接实现从 `transports/desktop.ts` 移至 `transports/host.ts`，命名改为 createHostConnection/HostConnectionBridge；运行时统一引用，不保留旧路径兼容副本。其超时、取消、事件和迟到释放逻辑继续共用。
- 验证：桌面及 Web HostClient 共 15 项测试通过；`npx vue-tsc --noEmit` 通过，工具仍发出 TLS 监听器数量警告。
- 剩余：需补平台选择及通用连接运行时的组合验证，确认浏览器路径不会触发原生调用；本步未完成，不进入第 8 步。

### 新设计第 7 步最终自动化记录

- `src/mono-web/src/platform/host/index.ts`：平台选择提取为入口使用的 createHostClient，按载体惰性创建适配器。
- 组合测试沿真实共用连接 createHostConnection → createBuiltinPluginHost → WebHostClient 发送 services.call，检查 HTTP 出口保留原插件身份、实例、API 版本和方法。桌面工厂设置为一旦构造就抛错，浏览器组合请求正常完成且构造次数为零。
- 网关核对：现有 mono.gateway-host-service 继续通过 mono.connection 访问 Remote 服务；未增加浏览器独立业务网关。原桌面参数和响应测试继续通过。
- 验证：`node --test scripts/tests/web-host.test.mjs scripts/tests/host-client.test.mjs`，16 项通过；`npx vue-tsc --noEmit` 通过。
- 验证边界：该组合测试是受控传输集成，不是浏览器真实业务端到端验收；后者仍按第 14 步执行。
- 状态：第 7 步代码与自动化核对通过，可顺序进入第 8 步取消、超时与迟到资源。

### 新设计第 8 步执行与验证记录

- `src/mono-web/src/plugin-host/transports/host.ts`：补齐底层传输抛出 AbortError/TimeoutError 时的宿主取消通知，复用原 requestId 和取消通道，避免只中断 fetch 等待。普通业务错误仍保持原处理。
- `scripts/tests/host-connection.test.mjs`：新增 7 项测试，覆盖发送前取消、传输中断、请求超时、连接关闭，以及取消后迟到的服务句柄、订阅和资源引用分别释放一次；迟到业务结果不回填。
- `scripts/tests/web-host.test.mjs`：补充共用连接 → WebHostClient 组合验证；取消请求及迟到句柄释放保留原插件/实例身份、页面标识和 CSRF，不更换页面归属。
- `src/mono-host/src/plugin_host/remote/calls.rs`：新增 2 项宿主取消测试，验证执行中的 Ticket 被标记取消、取消先到时由匹配请求消费，以及相同 requestId 不影响另一页面或模块；撤销实例不能登记新取消。
- 验证：`node --test scripts/tests/host-connection.test.mjs scripts/tests/web-host.test.mjs scripts/tests/host-client.test.mjs`，24 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib cancellation_tests`，2 项通过；`npx vue-tsc --noEmit` 通过。编译已有未使用项警告，类型工具仍有 TLS 监听器数量警告。
- 边界：取消是通知宿主并撤销等待/后续结果消费，不承诺回滚已执行的外部副作用。上述为受控传输和宿主注册表测试，未冒充真实浏览器端到端验收；桌面交互仍由用户验证。
- 状态：第 8 步代码及专项自动化通过；下一步按顺序核对第 9 步事件、断线清理及重连快照。

### 新设计第 9 步执行记录（进行中）

- `src/mono-web/src/platform/host/web.ts`：客户端记录 pong 时间，连续 45 秒未收到回复即关闭连接，触发原断线清理；关闭时清空事件接收器，旧连接不能继续分发事件。恢复入口沿用“重新连接”按钮刷新页面，不在旧租约上重试业务。
- `src/composables/useBuiltinUI.ts`：断线时先清除当前 session 引用，再销毁旧会话；原启动 Promise 即使迟到完成，也无法通过身份检查回填已断线的界面。
- `scripts/tests/web-host.test.mjs`：新增受控时间测试，覆盖 pong 延长存活、无回复超时、关闭后不再投递及旧连接不能继续调用宿主。
- `scripts/tests/gateway-events.test.mjs`：新增真实 Remote 客户端事件逻辑测试，确认接收器先就绪再 activate、激活时立即推送不丢失、重复序号只交付和确认一次、关闭后不消费迟到事件。已有快照不能覆盖较新事件、迟到订阅释放测试继续通过。
- 验证：WebHostClient、网关事件、共用连接、桌面 HostClient 合计 29 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web` 29 项通过；`npx vue-tsc --noEmit` 通过。测试工具的 MockTimers 实验提示及已有编译/监听器警告仍存在。
- 剩余：补齐断线后重新创建页面及实例、读取新快照并重新订阅的组合验证，以及实际 WebSocket 断开后的所属资源回收专项测试；本步尚未完成，不进入第 10 步。未启动桌面程序，未声称真实浏览器端到端通过。

### 新设计第 9 步最终专项验证记录

- `web/connection.rs`：从原处理函数提取相同的事件认证入口、WebSocket 收发循环及页面撤销操作，供生产入口和测试共用；生产仍在撤销页面后调用原宿主实例清理逻辑，没有新增第二条业务通道。
- 本地真实 HTTP/WebSocket 测试完成 101 升级后直接断开 TCP（不发 Close 帧），验证页面租约撤销、发送队列关闭、旧资源目录及旧页面权限消失，同时另一页面仍可用。同一登录重新打开得到全新 owner、空资源目录和新事件接收器。该测试运行实际套接字收发与页面清理，不装配 Tauri AppHandle；宿主实例释放继续由已有 operations 页面清理测试单独覆盖。
- `scripts/tests/web-host.test.mjs`：模拟刷新后重新构造客户端，重新创建页面、bootstrap 并获得新实例；旧连接拒绝后续请求，新请求携带新页面标识。
- `scripts/tests/gateway-events.test.mjs`：运行实际应用事件 composable，替换断线应用上下文后创建新订阅并读取新快照，验证旧订阅释放、旧快照和旧事件不回填、新事件继续交付。
- 验证：`node --test scripts/tests/web-host.test.mjs scripts/tests/gateway-events.test.mjs`，16 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`，30 项通过（含真实 WebSocket 断开及已有宿主实例清理测试）。
- 状态：第 9 步代码与专项自动化通过，允许按顺序进入第 10 步。恢复采用用户点击“重新连接”刷新并重建，不自动回放事件或复用旧句柄。真实浏览器完整界面重建仍留第 14 步，桌面交互由用户验证。

### 新设计第 10 步执行记录（进行中）

- `src/mono-web/src/plugin-host/transport/pageConnection.ts`：按 iframe 所属文档的 baseURI 将宿主激活地址转为绝对地址后比较；修复 Web 相对 frameUrl 与浏览器绝对 iframe.src 不相等，导致受限消息通道无法建立的问题。仍拒绝不同页面地址、srcdoc、allow-same-origin 和失效会话。
- `web/resources.rs` 与 `pages.rs` 链路核对：HTTP 不透明标识绑定页面和实例，包资源继续交给 PageRegistry 读取已验证归档；没有将任意磁盘路径暴露为资源。
- `src/mono-host/src/plugin_host/pages.rs`：修复带结尾斜杠的资源前缀继续追加路径时产生多余斜杠的问题，统一处理激活入口和固定容器内的子页面地址；浏览器固定容器与包资源均只允许 GET/HEAD。
- 新增 `scripts/tests/package-page.test.mjs` 4 项测试：相对 Web 地址、桌面地址、隔离条件拒绝和导航时关闭消息通道。此处使用受控 iframe 对象与实际 MessageChannel，不是浏览器加载测试。
- 新增 Rust `pages::browser_tests` 3 项：入口方法与未授权实例、带 capability 的内层页面/CSP/HEAD、编码路径穿越拒绝。路径测试先发现生成地址多斜杠的问题，修复后通过。
- 验证：`node --test scripts/tests/package-page.test.mjs scripts/tests/web-host.test.mjs`，15 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib browser_tests`，3 项通过；`npx vue-tsc --noEmit` 通过（沿用此前工具警告）。
- 剩余：已安装第三方插件包的真实 HTTP/浏览器加载、包修订变化与撤权后的访问拒绝组合验证尚未完成。本步保持进行中，不进入第 11 步；未启动桌面程序。

### 新设计第 10 步补充记录：真实归档 HTTP 与撤权

- 新增 `src/mono-host/src/plugin_host/pages_browser_tests.rs`，读取仓库实际发布的 MCP 1.0.3 插件包，经生产 package::inspect 完成归档校验，使用生产 PageRegistry 启动页面，再通过本地真实 HTTP 访问同一个 browser_serve。未创建另一套样例插件。
- 验证入口容器、HTML 和 MJS 实际字节与归档一致，脚本 MIME、HEAD、no-store、CSP 正确；另一 owner 访问为 403，归档外文件为 404。将缓存包修订设为与活动实例不匹配后返回 404；恢复修订再停止实例，容器和脚本均无法继续读取。
- 验证边界：HTTP 测试运行真实网络与生产归档读取逻辑，但不装配 Tauri AppHandle，不修改用户安装目录；不是已安装插件完整启动链或浏览器 JavaScript 执行测试。
- `web/resources.rs`：资源访问不再只检查页面 alive；复用 Sessions::page，同时检查登录有效性与宿主是否仍接受会话。新增不透明标识跨页、伪造、实例撤销及宿主停止后的拒绝检查。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web` 31 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib browser_` 7 项通过（包含本轮真实归档 HTTP 测试；两个集合有重叠，不累加计数）。
- 状态：第 10 步继续进行中。剩余为实际浏览器运行第三方插件、建立受限消息通道的联调验收；未将 HTTP 字节读取冒记为浏览器页面成功。未进入第 11 步。

### 新设计第 10 步浏览器联调记录

- 启动独立 `web_host` 示例及 Vite，实际使用 Chrome 访问授权入口；没有启动 Mono 桌面窗口。第一次受限执行因应用数据目录不可写，在插件存储初始化失败；允许使用应用数据目录后，同一构建正常启动，未为绕过权限修改存储逻辑。
- Chrome 主界面成功装配，显示现有曲库及已安装插件。Apple Music 设置入口读取成功，但该通用设置表单不计为隔离页面执行证明。
- 已安装小爱音箱 2.1.13 首次直接打开失败；核对清单确认其页面要求 `org.mono.miot.control`，当时后台未启动。启动原有后台服务后再次打开成功，浏览器可访问性树显示外层固定容器及内层 `ui/index.html` 两个 document，均为 `/api/mono/plugin/...` 授权地址。
- 内层页面实际显示“MIoT 智能音箱”“小爱音箱Pro · 待机”和“选择设备”，验证真实包脚本执行与原受限消息/服务读取链路，不是只读取 HTTP 字节。没有操作设备播放、修改账户或保存插件设置。
- 与前轮已通过的跨 owner、包修订不匹配、停止后资源拒绝及 sandbox 测试合并，第 10 步专项验收通过，允许按顺序进入第 11 步。完整业务/多载体回归仍按第 14 步验收，不据此宣布全文完成。
- 收尾：关闭插件页面并停止本轮 Web 宿主与 Vite；日志确认小爱后台清理计时器和资源，子进程 exitCode=0 并 release。未将验证用进程留在后台。

### 新设计第 11 步执行记录（进行中）

- `web/resources.rs`：生成浏览器资源地址、还原请求资源地址时，均复用 Sessions::page 检查登录和页面有效性；此前仅检查页面是否仍在 map，可能在租约失效但清理尚未完成期间继续转换。读取资源继续保留相同会话检查。
- 将原转换递归函数移至模块私有函数，供生产路径和专项测试共用，没有增加新的地址格式或业务字段。
- Rust 专项覆盖封面原图、缩略图、含本地路径版本参数的主题图片、文件资源及远程 URL；验证递归字段保持、缩略图标识、同版本地址复用、新版本生成不同不透明标识、本地路径不出现在浏览器地址、授权地址精确还原、跨页面还原拒绝。
- 核对：封面、背景图片和文件图片协议均设置 no-store，读取仍经过原服务的生命周期检查；没有把文件目录直接注册为公开 HTTP 静态目录。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::resources` 2 项通过；`node --test scripts/tests/image-resources.test.mjs` 6 项通过，包含换封面版本、缩略图与原图重试、取消后迟到资源释放及主题图片出口。
- 剩余：真实图片/文件 HTTP 响应、文件引用释放后的访问拒绝，以及浏览器换封面、主题和背景逐项验收仍待补齐。本步未完成，不进入第 12 步。

### 新设计第 11 步补充记录：真实图片 HTTP 与文件授权撤销

- `artwork/protocol.rs`：将既有响应封装提取为私有 reply，生产和测试共用同一个 MIME、长度、缓存及 HEAD 处理，未改变原图片输出格式。
- 新增独立 `artwork/protocol_tests.rs`：创建真实 PNG 文件，通过生产 ManagedDirectory 和图片 read 读取，经本地真实 HTTP 返回；验证完整文件字节、image/png、no-store、nosniff，以及 HEAD 的 Content-Length 与空正文。撤销文件作用域后再次 GET 返回空 404 且仍 no-store。
- 路径专项验证拒绝编码穿越、磁盘路径和非版本查询参数。临时文件只逐个删除本测试创建的文件和目录，不递归清理。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib artwork::protocol::tests`，2 项通过。此测试覆盖实际文件读取和响应封装，不装配完整 AppHandle 或浏览器资源 capability 门禁。
- 新发现缺口：`storage_files/http_resource.rs` 对视频等非图片仍返回独立 127.0.0.1 随机端口地址，Web 转换目前只覆盖 mono-image；尚不满足本文“浏览器同源授权 HTTP 地址”的全部文件出口要求。后续需保持现有引用权限、释放与 Range 读取语义再接入 Web 入口，不能仅替换 URL 字符串。
- 剩余：文件引用 closeResource 后的真实 HTTP 拒绝、非图片同源出口及 Range、浏览器换封面/主题/背景逐项验收。本步继续进行中，不进入第 12 步。

### 新设计第 11 步补充记录：非图片同源流式出口

- `storage_files/http_resource.rs`：新增仅供宿主使用的 owns_url 检查。地址必须匹配当前文件服务的协议、IP、端口及有效注册条目，拒绝用户信息、查询和 fragment；沿用原 Access、Reader 和到期检查。不是任意 localhost 转发器。
- `web/resources.rs`：原文件服务签发且仍有效的本机 URL 同样转换为绑定页面的不透明同源地址；还原时保持原文件引用。未匹配注册表的外部及本机地址不被收入文件转发通道。
- 新增 `web/file_resource.rs`：资源读取先校验页面与 token，再确认 URL 仍属于有效文件注册表；通过关闭代理和重定向的客户端访问原文件服务。只传 Range，不传浏览器 Cookie/CSRF。保留 Content-Type、Content-Length、Content-Range、Accept-Ranges 和原状态码，统一 no-store/nosniff；响应按块转发，避免整份视频读入内存，每次交付块前后检查页面租约。
- `web/connection.rs` 在原同源资源入口分流，图片仍复用原图片协议；未新增业务接口。增加 futures-util 用于有背压的响应流，锁文件同步更新。
- 新增本地真实 HTTP 转发测试，覆盖 206 及精确字节、HEAD 空正文/长度、416、Cookie 不外传、页面撤销后响应流失败；新增已签发文件 URL 转换与还原专项测试。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web`，34 项通过。
- 验证边界与剩余：转发测试使用可控 HTTP 上游，未冒充真实文件注册表 closeResource 全链路测试。后者与浏览器换封面、主题、视频背景验收仍待补。本步保持进行中，不进入第 12 步。

### 新设计第 11 步补充记录：真实文件引用注册与释放

- 新增独立 `storage_files/http_resource_tests.rs`，通过生产 Domains、仓库授权、Lifecycle 和 authorize_runtime，使用现有封面编辑及文件后端清单创建有效 Access；未添加绕过权限的测试构造接口。
- 真实文件经过 ManagedDirectory、Reader、Resources::open 注册，在实际文件服务上通过 HTTP 检查完整字节、Range 206、HEAD、no-store。确认伪造路径、查询、fragment 和错误主机不属于已签发 URL。
- 跨实例 close 被拒绝且原引用仍可用；所属实例 close 后 owns_url 为 false，原 HTTP 地址返回 404。另一个有效引用在消费者实例停止后同样失效并返回 404。
- 真实 PNG 经过 Resources::open_image 和 image 读取，验证 MIME 与精确字节；所属实例 close 后 image 拒绝继续读取。测试只创建临时数据域和文件，未访问或修改用户应用数据。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib real_registered_file` 1 项通过，覆盖上述多种场景；`node --test scripts/tests/image-resources.test.mjs` 6 项通过。
- 验证边界：本测试执行 closeResource 后端实际调用的 Resources::close，未通过完整 Remote RPC 触发该方法；与前轮同源转发测试分层验证。浏览器换封面、主题、视频背景逐项验收仍未完成，第 11 步继续进行中，不进入第 12 步。

### 新设计第 11 步补充记录：流式响应中的引用释放

- 发现并修复 `web/file_resource.rs` 的释放缺口：此前流式响应只逐块检查页面 alive，文件引用单独关闭而页面继续存活时，上游已缓冲的数据仍可能继续交付。
- 现在交付每块数据前后均重新检查页面租约和实际文件注册表 owns_url；文件引用关闭、文件授权撤销或到期后，当前响应流失败，不再继续交付缓冲块。请求发送前和上游响应到达后也使用同一检查。
- 扩展实际 HTTP 上游测试：保持页面 alive，仅撤销文件授权条件，确认响应正文读取失败；原页面撤销、Range、HEAD、416 与 Cookie 不转发检查继续通过。
- 验证：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::file_resource`，1 项综合测试通过。
- 本轮启动仅 Web 宿主和 Vite，Chrome 主界面正常进入；自动化检测到浏览器窗口存在用户输入后停止 UI 操作，未修改封面或主题，也未将该尝试记作资源显示验收通过。验证用 Web/Vite 进程已停止。
- 剩余：浏览器换封面、主题图片和视频背景的完整实际验收。本步仍进行中，不进入第 12 步。

### 新设计第 11 步补充记录：浏览器资源验收续查

- 按 Web 开发入口启动独立宿主与 Vite；未启动桌面 Mono。第一次直接启动缺少 `MONO_WEB_ENABLED`，宿主未启动；按 `scripts/dev-web.ps1` 的环境参数重启后，日志确认 Web 服务在 `localhost:1420` 正常就绪。
- 隔离预览直接访问 Vite 首页时被正确拒绝，提示须从 Mono 发放的授权地址进入；这不是资源加载失败。宿主已向系统浏览器打开一次性授权入口，但本轮浏览器控制在确认 Windows Chrome 当前地址时触发安全停止，因此未继续操作该窗口，也未修改任何封面、主题或用户数据。
- 结束时已停止本轮 Web 宿主和 Vite。Vite 日志中的 `ECONNREFUSED` 是宿主退出后的代理请求，不作为第 11 步实现缺陷或资源验收通过的证据。
- 剩余：使用可安全确认地址的授权浏览器完成换封面、主题图片及视频背景的页面验收；第 11 步仍未完成，不进入第 12 步。

### 新设计第 11 步补充记录：授权浏览器重试

- 按正确顺序先启动 Vite，再以 `MONO_WEB_ENABLED=1` 和 `MONO_WEB_OPEN=1` 启动 Web 专用宿主；Web 服务检查通过并报告 `localhost:1420` 已就绪。没有启动桌面 Mono。
- 隔离应用内浏览器打开普通 Vite 地址后，宿主按设计拒绝未授权会话并提示“请使用 Mono 打开的授权页面连接”。宿主已将短期授权入口交给系统浏览器；本机浏览器控制因无法可靠确认 Windows Chrome 当前地址而停止，未从窗口或日志提取授权令牌，也未绕过授权流程。
- 本轮没有对封面、主题或视频背景做页面级验收。Web 宿主与 Vite 已关闭。
- 第 11 步仍未完成；后续需要在可确认地址的浏览器里打开宿主发出的授权入口，再逐项验收。不得以普通 Vite 页面、后端单测或已通过的字节级测试替代这部分验收，也不进入第 12 步。

### 新设计第 11 步补充记录：歌词样式预览与授权网页复验

- 用已授权的 Chrome 网页进入 Mono 主界面，确认本地曲库封面、歌词页的大封面与模糊背景、主题预览图片均能显示；没有启动桌面 Mono。
- 打开“歌词样式”设置时，浏览器错误边界显示“此界面暂时无法显示”。DevTools 明确记录 `Default cover service is unavailable`，来源是样式预览使用的默认封面组件没有获得 `mono.default-cover` 服务。
- 修复 `mono.settings-lyrics`：在插件注入声明及清单中增加必需的 `mono.default-cover` 服务，并在歌词设置页根部通过 `withDefaultCover` 提供给预览子树。没有改歌词样式数据或保存任何用户偏好。
- `npm run build`（包含 `vue-tsc --noEmit`）通过。重启 Web 专用宿主后再次从授权入口进入网页，歌词样式预览及“背景”分类正常显示；当前背景来源为“封面”，展示正在播放歌曲的专辑封面。网页重新进入期间观察到一次宿主连接拒绝，是旧宿主退出后的短暂断连；新宿主授权会话已正常加载曲库与设置。
- 范围校正：此前把局部 `video` 渲染分支和通用文件流转发误当成 Mono Web 已接入视频背景，因而错误地把视频播放列为第 11 步剩余验收。它们不能证明产品功能已完整接通。Mono Web 当前已接入的图片背景与相关文件资源继续按本步验收；视频背景应先作为独立功能开发，不阻塞本步。
- 剩余：歌词样式预览修复后的其他授权网页资源路径仍需按清单确认。本步继续进行中，不进入第 12 步。

### 新设计第 11 步补充记录：授权网页资源续查（插件页面按用户指示跳过）

- 本轮启动 Web 专用宿主后在 Chrome 的 Mono 主界面确认曲库歌曲缩略图和封面可见；先前已在授权网页确认歌词页大封面、模糊背景及主题预览图片可见。没有修改封面、主题或用户设置。
- 用户明确要求本轮不要验收插件。插件入口及预览已有第 10 步的专项自动化与 Chrome 隔离页联调记录，本步不重复打开或检查第三方插件。
- 执行用户纠正前，曾误打开“小爱音箱”插件页面；页面显示“插件页面无法加载”。关闭本轮 Web 宿主时，日志显示该插件因已保存账号启动了自动登录并尝试刷新令牌。该插件检查超出用户本轮授权范围，结果不作为第 11 步验收；宿主进程已停止，不再执行插件相关操作。
- 未在本轮选择文件或更换封面，避免对用户数据产生写入。原图重试、换封面后的缓存刷新、文件引用释放后的访问拒绝等真实页面链路仍未验证。
- 在不启动宿主、不加载插件的条件下复跑离线专项：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::resources`（3 项）、`plugin_host::web::file_resource`（1 项）、`artwork::protocol::tests`（2 项）、`real_registered_file`（1 项），以及 `node --test scripts/tests/image-resources.test.mjs`（6 项），全部通过。覆盖版本地址变化、缩略图失败后回退原图、授权文件 Range/HEAD、引用关闭和撤权后的拒绝读取。
- 范围归属：第 9 节要求的插件入口/预览隔离由第 10 步验收；本步聚焦图片及文件资源，不重复验插件。视频背景不属于 Mono Web 当前已接入功能。
- 剩余：需要在隔离的测试曲库中完成真实网页“换封面后刷新”链路。本机 Web 宿主启动会拉起已启用的插件并触发其账号自动登录，故本轮不再启动宿主做该项；当前测试只验证资源服务与地址版本变化，不能冒记为网页保存流程通过。本步保持进行中，不进入第 12 步。

### 新设计第 11 步补充记录：隔离曲库封面验收尝试

- 为避免接触用户曲库及其已启用插件，本轮配置了新的 Web 宿主应用标识；对应的 Roaming 应用数据目录启动前不存在。此隔离配置不会读取生产应用数据目录。仅创建了工作区内的 1 秒 WAV 和 BMP 临时样本，尚未导入曲库或保存元数据。
- Web 宿主日志报告 `localhost:1420` 已就绪；可访问性树确认空白隔离曲库已进入 Mono 主界面。启动日志仅出现内置音频及下载 worker，没有第三方插件启动记录。未启动桌面 Mono，也未打开插件页面。
- 浏览器控制能力随后无法绑定桌面 Chrome 窗口（当前可用的浏览器列表不包含该 Chrome 实例，系统浏览器选择接口返回不可用）。因此未能通过网页选择样本、编辑歌曲封面或验证保存后的缩略图刷新；未把未执行的步骤记作通过。
- 本轮 Web 宿主进程会话在浏览器控制异常后已不可由会话句柄管理；未能可靠识别它对应的 Node 子进程，故没有按名称终止任何可能属于用户或 Codex 的 Node 进程。临时样本留在 `.web-resource-check`，隔离应用数据目录未发现。后续应先恢复可用的浏览器控制/有精确进程身份的 Web 专用启动会话，再完成实际网页换封面。
- 状态：第 11 步继续进行中，不进入第 12 步。视频背景仍不在 Mono Web 当前接入范围内，不作为本步验收项；不重复验收插件。

### 新设计第 11 步用户验收交接

- 用户指定由自己验收本步真实网页换封面刷新。本步开发者代码及专项自动化记录不代替该验收，最终结果待用户反馈。
- 临时样本位于工作区 `.web-resource-check/Mono Web Cover Refresh Test.wav` 与 `.web-resource-check/Mono Web Cover Refresh Test.bmp`。测试应用数据目录未创建；没有把样本导入用户曲库。
- 继续后续开发时保留第 11 步“用户验收中”状态；收到用户实际结果后再补写验收结果。

### 新设计第 11 步用户验收结果

- 用户确认真实网页换封面刷新验收成功。
- 第 11 步代码、专项自动化和用户实际网页验收均完成；视频背景不属于 Mono Web 当前已接入功能，本结论不包含视频背景或插件页面验收。

### 新设计第 12 步执行记录

- 步骤及状态：第 12 步代码与专项自动化检查通过。
- 对应要求：第 10 节浏览器全屏、原生窗口能力及入口显示规则。
- 实际改动文件与行为：`src/mono-web/src/platform/window/types.ts` 增加窗口载体能力；桌面实现报告全屏及原生控件可用，Web 实现报告仅在浏览器支持时可全屏且不提供原生控件。`src/composables/useLyricsFullscreen.ts` 按平台能力启用浏览器全屏，并监听 `fullscreenchange` 同步 Escape 等浏览器退出操作；桌面保留最大化状态恢复路径。`src/mono-web/src/plugins/window-controls/components/WindowControls.vue` 在 Web 隐藏最小化、最大化和关闭控件。
- 验证命令及结果：`node --test scripts/tests/window-platform.test.mjs`，4 项通过，覆盖 Web 全屏进出、原生窗口控件不可用及不支持操作拒绝；`npx vue-tsc --noEmit` 通过（Node 提示现有 TLS listener 数量警告）。
- 剩余缺口：Web 全屏的用户手势及浏览器显示效果由第 14 步真实浏览器回归；第 11 步真实换封面刷新仍由用户验收中。
- 用户桌面验收项：桌面窗口控件和歌词全屏操作；不启动桌面程序，由用户验证。
- 是否满足进入下一步条件：窗口能力代码与自动化检查满足，可按顺序进入第 13 步；第 11 步用户验收保持待反馈。

### 新设计第 13 步执行记录

- 步骤及状态：第 13 步代码核对及专项自动化检查通过；未启动实际 Web 宿主，避免触发插件生命周期，真实浏览器完整回归按第 14 步处理。
- 对应要求：第 10、11 节，Web 独立启动、开发 HTTP/WebSocket 代理、生产前端资源和可读启动错误。
- 实际改动文件与行为：核对 `scripts/dev-web.ps1` 与 `package.json`，`npm run web:dev` 启动 Vite 和 `web_host --web`，不调用桌面启动器；核对 `vite.config.ts` 根据同一 `MONO_WEB_PORT` 配置代理并代理 WebSocket；核对 Tauri `frontendDist: ../dist` 与 Web 运行时生产入口检查、开发 Vite 就绪检查、资源缺失提示及浏览器打开失败不停止服务。新增 `scripts/tests/web-startup.test.mjs`，覆盖默认/自定义端口、HTTP/WebSocket 代理、固定 Vite 端口、仅扫描根入口和 Web 命令不转入桌面启动器。
- 验证命令及结果：`node --test scripts/tests/web-startup.test.mjs` 2 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::startup` 3 项通过；`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib plugin_host::web::runtime` 5 项通过；`cargo check --offline --manifest-path src/mono-desktop/Cargo.toml --example web_host` 通过；`npm run build` 通过，生产构建生成入口及资源。Rust 有既存未使用代码警告；Node 有既存 TLS listener 数量警告。
- 剩余缺口：本轮没有启动 Web 宿主做真实端到端启动，以免超出本轮不验收插件的范围；完整真实浏览器及跨业务回归留第 14 步。第 11 步真实网页换封面刷新仍由用户验收中。
- 用户桌面验收项：无；没有启动桌面应用。
- 是否满足进入下一步条件：第 13 步代码与自动化检查通过；完整第 14 步需等第 11 步用户验收结果，再按文档完成回归与交付。

### 新设计第 14 步执行记录（进行中）

- 步骤及状态：第 11 步真实网页封面刷新已由用户确认成功；开始完整回归和交付核对。
- 对应要求：全文，真实浏览器业务、共享播放状态及资源清理；桌面运行仍由用户验证。
- 实际改动文件与行为：记录第 11 步用户验收成功。隔离 Web 启动中发现 `cache_settings::initialize` 在播放 Remote 装配前提前发出 `cacheChanged`，导致启动日志出现 Remote handle 未授权错误；调整 `src-tauri/src/player/cache_settings.rs` 和 `src-tauri/src/store.rs`，初始化只应用缓存设置，只有用户后续更改设置才广播事件。Web 设置与导航进入、浏览器全屏能力和无原生窗口控件已在隔离 Chrome 页面观察；未打开插件入口。
- 验证命令及结果：`cargo test --offline --manifest-path src/mono-desktop/Cargo.toml --lib`，137 项通过、1 项忽略；`cargo check --offline --manifest-path src/mono-desktop/Cargo.toml --lib` 通过；`node --test scripts/tests/host-client.test.mjs scripts/tests/host-connection.test.mjs scripts/tests/web-host.test.mjs scripts/tests/web-startup.test.mjs scripts/tests/window-platform.test.mjs scripts/tests/image-resources.test.mjs scripts/tests/gateway-events.test.mjs`，43 项通过；`npm run build` 通过（第 13 步）；另完成隔离 Web 宿主启动并到达空白曲库页面。关闭隔离宿主后确认 1420 与 17332 端口均无监听；临时样本及隔离资料目录已清理。
- 剩余缺口：真实浏览器的本地扫描、播放、第二标签页共享播放快照尚未验收。扫描目录选择器关闭后，曲库仍显示无扫描目录；随后浏览器控制焦点切回 Codex，按用户控制中断规则停止操作，未启动扫描或播放，也未记通过。缓存事件初始化时序修复已通过全量 Rust 编译和单元检查，但因浏览器交互中断，尚未再次启动真实宿主确认启动日志不再出现该错误。资源引用释放、撤权、Range/HEAD 与重连清理已有对应自动化覆盖。
- 用户桌面验收项：桌面窗口、托盘、歌词与播放验证由用户负责；本轮没有启动桌面 Mono。
- 是否满足进入下一步条件：不适用（最后一步）；第 14 步仍进行中，待真实浏览器播放与跨页共享回归完成后再交付。

### 新设计第 14 步用户验收结果

- 用户确认第 14 步真实浏览器验收通过，作为完整浏览器业务、共享播放状态及资源清理的人工回归结果。
- 步骤及状态：Web 端第 14 步完成。前述自动化结果保持有效；用户验收覆盖此前因浏览器控制中断而未完成的真实浏览器扫描、播放和跨标签页共享状态路径。
- 插件页面未纳入本轮重复验收；桌面窗口、托盘、桌面歌词及桌面播放仍由用户验证，不以 Web 验收代替。
- 是否满足进入下一步条件：全部 14 步 Web 开发流程完成；桌面用户验收单独记录，不阻塞 Web 交付。
- 用户桌面验收项：窗口、托盘、桌面歌词及桌面播放，仍由用户验证。
- 是否满足进入下一步条件：当前已是最后一步；所有检查和记录完成后方可交付。


### 独立宿主

生产 Web 路由由 `mono-host.exe` 提供，不依赖桌面进程；服务默认关闭。可以通过 `mono-cli web start --port 17332 --open`、`mono-cli web stop` 按需启停，桌面和播放不重新初始化。
