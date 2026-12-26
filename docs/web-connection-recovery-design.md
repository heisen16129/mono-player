# Web 连接恢复设计

本文参考 DeepSeek Harness 的 Connection generation 与 Gateway stream recovery 设计，定义 Mono Web 页面发生短暂断网、浏览器休眠或 Web 服务重启后的恢复行为。实施进度记录在文末；真实浏览器验收由用户完成。

## 1. 目标

- Web 服务短暂不可用或 WebSocket 意外关闭后，页面自动尝试恢复，不要求用户手动刷新。
- 恢复时重新建立认证页面租约和前端插件实例，不沿用被服务端撤销的页面身份、请求或资源句柄。
- 连接状态、业务实例和业务状态有清晰的所有者；每次连接恢复都形成新的连接代次。
- 临时断线不把整个页面误报为插件启动故障；宿主停止、权限失效和协议错误仍明确呈现。
- 不重放结果不确定的业务请求，不假设普通通知可以补发。

## 2. 参考 Harness 的边界

Harness 将恢复拆成两层：Connection 恢复物理载体并发布新 generation；Gateway 或业务 Client 在 generation 可用后重开各自的逻辑流。状态型数据通过新的基线快照替换或收敛，不能回放的通知明确不补发。

Mono 对应划分：

| Harness 概念 | Mono 对应职责 |
| --- | --- |
| Connection | `src/mono-web/src/platform/host/web.ts`：HTTP/WebSocket 建连、重试、状态和 generation |
| Gateway 逻辑流 | 现有 `mono.gateway-host-service` Remote 事件接收与订阅 |
| 页面 Peer/作用域 | Rust `mono.web-connection` 的登录会话和页面租约 |
| Client 模型/基线 | 新连接代次中的内置插件树；各业务服务重新读取自身快照 |
| UI 连接状态 | `useBuiltinUI` 与恢复页面：连接中、恢复中、未授权、宿主不可用 |

不引入 Harness 的 Typert、React、mux 线协议，也不创建第二套业务 API。Mono 继续使用现有 HostClient、Remote 请求和 `RemoteEventPush` 契约。

## 3. 当前行为与必须改变的点

当前浏览器客户端在 `src/mono-web/src/platform/host/web.ts` 中：

1. 连接成功后每 15 秒用文本帧 `ping` 检查 `pong`。
2. 45 秒未收到文本 `pong` 就主动关闭 WebSocket。
3. 服务端 WebSocket 关闭会撤销页面租约并清理该页插件实例、订阅和资源。
4. 客户端将连接状态设为 `disconnected`，清空事件接收器；缓存的 `connected` Promise 不会重建。
5. `useBuiltinUI` 把 `disconnected` 当作永久失败，销毁当前应用插件会话；只有刷新页面才重新启动。

主要风险是浏览器后台计时器限速或系统休眠导致应用层心跳误判；连接真的断开后也没有自动恢复。单独增加 WebSocket 重连仍不够，因为服务端的旧页面租约不可复用。

## 4. 连接模型

### 4.1 连接代次

WebHostClient 为每次成功建立的事件通道分配单调递增的本地 `generation`。一次 generation 绑定以下全部对象：

- 当前认证 Cookie/CSRF 信息；
- 新建的页面租约 `page`；
- 唯一 WebSocket；
- 该页面对应的 Host 插件实例和事件接收器；
- 该代次创建的资源地址与取消句柄。

generation 失效时，上述对象整体失效。迟到 HTTP 响应、旧事件帧及异步初始化结果必须校验 generation，不能写入新代次状态。

连接状态建议：

```ts
type WebConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable'
  | 'unauthorized'
  | 'stopped';

interface WebConnectionSnapshot {
  state: WebConnectionState;
  generation: number;
  attempt: number;
  retryAt?: number;
  message: string;
}
```

桌面 HostClient 不需要模拟浏览器重试状态；共享 HostClient 只增加 Web 可观察能力，不改变桌面通信路径。

### 4.2 心跳

- 删除浏览器每 15 秒发文本 `ping`、45 秒未收到文本 `pong` 就主动 `close()` 的逻辑。
- 使用 WebSocket 协议层 Ping/Pong 保活，由宿主端定时发送协议 Ping，浏览器网络栈自动响应 Pong；宿主根据协议 Pong 判断对端存活。
- 浏览器 JavaScript 不自行把后台定时器准点执行作为连接存活条件。
- 收到 `close`、`error`、HTTP 请求失败或宿主不可达时，进入同一恢复状态机。协议格式错误、版本不匹配和身份拒绝不能伪装成普通网络抖动。

当前 Rust WebSocket 层已有协议 Ping 与 45 秒活动期限，需实现时核实 Axum/Tungstenite 在浏览器连接上的 Pong 收发行为；应用层文本 ping/pong 不能与协议控制帧混为一谈。

实现核对：Rust 服务端每 15 秒发送 WebSocket 协议 Ping，并以收到的协议 Pong 更新存活时间。浏览器 WebSocket API 不暴露协议 Pong 给 JavaScript；浏览器网络栈负责自动响应。因此客户端不再另发文本心跳或用后台 JavaScript 定时器判定服务端连接失效。当前源码核对了 Axum/Tungstenite 收发路径，真实浏览器收发仍需用户验收。

## 5. 恢复状态机

```text
connecting ─成功→ connected
connected ─载体中断→ reconnecting
reconnecting ─恢复成功→ connected（generation + 1）
reconnecting ─凭据无效→ unauthorized
reconnecting ─版本/协议不兼容→ unavailable（终止自动重试并提示刷新或更新）
reconnecting ─暂时不可达→ reconnecting（退避后重试）
任意状态 ─页面关闭→ stopped
```

重试规则：

1. 使用带抖动的指数退避，例如 1 秒、2 秒、4 秒、8 秒，封顶 30 秒；每次物理尝试最多创建一个 Socket。
2. 页面恢复可见或浏览器触发 `online` 时，可提前触发一次受并发保护的尝试；不能叠加多个重试循环。
3. 只有明确的授权拒绝、协议/版本不兼容或用户关闭页面才停止自动重试。普通网络错误、服务暂时未启动和握手失败继续重试。
4. 页面显示“正在重新连接 Mono 服务”及当前状态。重试中不显示“插件启动失败”，提供手动立即重试入口作为辅助，而非唯一恢复方式。
5. 收到用户关闭/卸载页面时取消计时器、Fetch、候选 Socket 和所有重试。

## 6. 单次恢复握手

一次新 generation 必须完整执行下列步骤，不能复用旧 `page`：

1. 调用 `GET /api/mono/runtime`，校验 API/Web 版本并读取最新 CSRF。
2. 使用现有同源 Cookie 调用 `POST /api/mono/page`，获取全新的页面租约。
3. 使用新租约打开 `/api/mono/events?page=...` WebSocket，等待 `open`。
4. 仅在 WebSocket 成功打开后发布 `connected` 和新的 generation。
5. 重新执行浏览器主界面的 HostClient `bootstrap('application')`，创建全新插件实例树。
6. 新实例按既有生命周期执行 `ready`；业务插件先注册事件接收器，再创建 Remote 订阅，并读取各自的最新快照。
7. 新代次成功初始化后移除恢复遮罩，恢复正常页面操作。

Cookie 到期或服务进程重启导致旧登录无效时，`runtime/page` 返回授权错误。不得在浏览器自行制造管理权限或无限重复原来的单次启动 token；应显示需要从 Mono 重新打开/授权连接，并停止此类错误的自动重试。

握手未完成而 Socket 未成功打开时，服务端创建的未连接租约会按现有短期清理规则回收；客户端仍必须丢弃该租约并为下一次尝试重新申请。

## 7. 业务会话与事件恢复

- 载体 generation 变化会使旧页面插件实例失效。`useBuiltinUI` 负责停止旧实例引用、清空旧服务绑定并在新 generation 上重新 bootstrap。
- generation 内部事件接收器只能服务该 generation；旧连接关闭后不把旧 receiver 搬到新页面。新插件实例重新注册 receiver，再激活订阅。
- 状态型数据由现有服务查询/快照重新读取，例如曲库统计、播放状态、播放队列、设置和下载任务；业务服务继续作为权威数据源。
- 普通通知不回放。需要持续无遗漏的领域必须由其业务协议提供快照、游标或序号补齐；不能由通用 Connection 猜测。
- 新快照与初始化期间到达的事件要遵守现有订阅序号规则，避免旧快照覆盖更新事件。
- 资源 URL、插件 iframe 通道和取消句柄绑定旧租约时立即失效；新代次重新获取。旧代次迟到资源释放，不回填 UI。

## 8. 请求重试与重复副作用

连接自动重建不等于自动重放业务操作：

- 断线前已发送但无响应的 Remote 请求，其执行结果不确定；通用层不得重发。
- 播放/暂停、队列修改、收藏、文件写入等会产生副作用的方法尤其禁止自动重试。
- 只允许业务调用方在新 generation 上重新读取状态或发起新的用户操作。
- 如未来某个领域确需安全重试，由该领域定义幂等键、去重范围及过期语义；不在通用 HostClient 增加隐式重试。
- 请求取消仍调用现有 HostClient `cancel`；generation 失效时清理本代次待处理请求并返回明确的连接错误。

## 9. 页面体验

| 状态 | 页面行为 |
| --- | --- |
| 首次连接 | 显示连接中，不装载尚未授权的业务树 |
| 已连接 | 正常页面 |
| 短暂断线/重试 | 显示轻量恢复状态；页面保留可呈现内容，但禁用会失败的宿主操作；不弹出插件启动错误 |
| 恢复成功 | 新代次重建业务树、读取新快照和重新订阅；恢复正常交互 |
| 未授权 | 停止自动尝试，提示重新从 Mono 打开授权页面 |
| 版本或协议不兼容 | 停止快速重试，提示刷新页面或更新宿主/前端 |
| 页面关闭 | 撤销当前页面，不影响其他标签页和全局播放器 |

## 10. 代码职责建议

| 文件/模块 | 职责 |
| --- | --- |
| `src/mono-web/src/platform/host/web.ts` | Web 物理连接状态机、握手、退避、generation、代次校验和资源清理 |
| `src/mono-web/src/platform/host/types.ts` | HostClient 可观察连接快照与 Web 状态类型 |
| `src/composables/useBuiltinUI.ts` | 监听 generation，销毁旧应用会话并在新代次重新 bootstrap |
| `src/mono-web/src/plugin-host/ui/components/PluginUIRecovery.vue` | 首次失败、重试中、未授权、版本错误的页面反馈 |
| `src/mono-host/src/plugin_host/web/connection.rs` | 服务端认证、租约归属、协议 Ping/Pong、断开清理；不实现业务重放 |
| `src/mono-web/contracts/src/web-host.ts` | 只承载跨端确需共享的传输类型；不放业务 API |

不得把恢复状态机、业务快照、插件重启和页面展示都塞进入口组件或一个巨型连接函数。重试控制与一轮握手可拆为 `src/mono-web/src/platform/host/web/` 下两个有清晰输入输出的模块；只有实际出现第二个使用者时才抽象共用逻辑。

## 11. 分阶段实施与验收

### 阶段 A：传输层

- 移除客户端文本心跳超时主动关闭；明确协议 Ping/Pong 由哪端产生与处理。
- 建立可取消、单实例、带抖动退避的物理重试器与状态快照。
- 每轮重试使用新页面租约；区分临时不可达、未授权、版本不兼容和主动停止。
- 验收：暂停 Web 服务后页面进入重试态；恢复服务后自动恢复连接；只有一个活跃页面租约和一个活跃 Socket；取消后不再尝试。

### 阶段 B：应用代次

- 连接层成功恢复后递增 generation。
- 旧应用插件树完整释放，新 generation 重新 bootstrap 和 ready。
- 所有旧代次异步回调、事件和资源被拒绝或释放。
- 验收：断线期间触发的旧请求结果不回填；恢复后可正常调用 Remote，旧插件实例和资源不残留。

### 阶段 C：业务状态

- 核对每个状态型 UI 是否通过现有服务读取新快照。
- 核对订阅顺序、快照/事件竞争、重复事件和普通通知不回放的表现。
- 验收：播放状态、队列、曲库、设置及下载显示与宿主当前值一致；断线期间不可回放的通知没有被伪装成已收到。

### 阶段 D：用户验收

- 用户在真实浏览器分别验证：短暂停服务再启动、网络断开再恢复、切换后台标签页、电脑睡眠唤醒、登录过期和服务进程退出。
- 记录每个场景的状态提示、自动恢复时间、是否需要重新授权及业务快照结果。
- 桌面交互仍由用户验证；不由本方案自动启动桌面端。

## 12. 明确不做

- 不回放断线期间所有 Remote 事件。
- 不重试结果不确定的业务请求。
- 不复用已撤销的页面租约、插件实例或资源 URL。
- 不在通用连接层为每个业务保存另一份状态。
- 不把授权失败、版本错误或协议破坏无限包装成网络重试。
- 不改变现有 Remote 方法参数、返回对象或统一响应格式。

## 13. 实施进度与逐项记录

### 阶段 A：传输层恢复 — 已实现，待浏览器验收

- `src/mono-web/src/platform/host/web.ts`：移除 15 秒文本 Ping 与 45 秒文本 Pong 主动断连；保留 WebSocket 协议层存活检测。HTTP、页面租约和 WebSocket 握手失败进入单一恢复循环；采用 1 秒起步、指数增长、最高 30 秒并带抖动的退避。浏览器恢复可见、网络 `online` 和用户立即重试会提前唤醒等待中的重试。
- 每轮握手重新读取 runtime/CSRF、申请新页面租约、创建新 Socket；只有 Socket 打开才发布新 generation。页面关闭会清理计时器和连接；进入 BFCache 时挂起，恢复显示后重新握手。
- 未授权、版本不匹配和错误响应/事件格式进入终止状态；宿主或网络暂不可达继续重试。HTTP 5xx 按暂时不可用处理。
- `src/mono-web/src/platform/host/web/retry.ts`：独立管理退避时间和立即唤醒，避免连接入口承担计时器细节。
- 未自动重放 Remote 业务调用；断线时取消该代次的等待中 HTTP 调用，后续调用返回服务暂不可用，旧 generation 的迟到响应会丢弃。

### 阶段 B：应用代次 — 已实现，待浏览器验收

- `src/mono-web/src/platform/host/types.ts`：连接快照增加 generation、重试次数和预计重试时间；桌面适配器保持原行为，不生成浏览器连接状态。
- `src/composables/useBuiltinUI.ts`：短暂重连期间保留现有页面视图；新 generation 成功后才释放旧内置插件会话并建立新会话。终止状态释放旧会话，显示授权或协议提示。
- `src/App.vue`：仅实际断线恢复期间显示状态与立即重试；首次启动使用原有启动界面，不显示“正在恢复”。重连期间用遮罩阻止用户触发依赖旧页面租约的操作；新会话尚未恢复业务初始化时遮罩继续保留。
- `src/mono-web/src/plugin-host/ui/components/PluginUIRecovery.vue`：区分未授权、协议/版本错误和可重试断线；授权失效提示从 Mono 重新打开授权页面。

### 阶段 C：业务状态与事件 — 已实现，待浏览器验收

- `src/composables/useAppBootstrap.ts`：只有新内置 UI 会话和 HostClient generation 匹配就绪后，才重新读取设置、曲库、播放会话/队列、最近播放、收藏、歌单、下载，并重新启动播放队列、下载和桌面歌词事件监听。
- Remote 事件接收器按旧 Socket 关闭时清理；新页面会话重新注册和订阅。普通断线通知不回放；状态以新会话查询到的快照为准。
- 原页面租约的服务端清理仍由既有 Web `close` 生命周期执行；旧 HostClient 请求迟到时按 generation 校验拒绝，未增加通用业务请求重放。

### 阶段 D：用户浏览器验收 — 待完成

- 自动化测试脚本此前按用户要求已删除，本轮未新增或运行测试脚本。
- `npx vue-tsc --noEmit` 通过；`npm run build` 通过。构建仅报告仓库既有的 Node EventEmitter 监听器警告、桌面歌词动态/静态导入警告及主 bundle 体积提示。
- 尚未通过真实浏览器实际停启 Web 服务、切断/恢复网络、切换后台标签、睡眠唤醒及登录过期来验收；桌面端也未启动。需要用户按阶段 D 场景验收并反馈结果。
