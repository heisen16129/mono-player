# Host JS 独立 HTTP 插件开发

适用于需要自己提供 HTTP 服务的 Client + Host JS 插件，例如小爱音箱和 Mono MCP。插件之间不共用端口，每个 HTTP 插件由 Mono 启动独立的 QuickJS 工作进程。监听、请求处理及流式响应均在该进程内执行，Mono 主进程只管理生命周期、授权和已注册服务调用。

## 包声明

在规范 `package.json` 中声明 `host-js` 模块的 `http: true` 和 `remoteContract`，执行权限只声明 `runtime.host-js.execute`。公开服务仍通过 `provides` 和 Remote 契约声明，不增加 HTTP 专用插件类型。

媒体资源仍受已有数据权限 `source.media.read` 保护。普通 HTTP 模块不需要媒体协议或媒体访问授权。独立进程在成功加载入口文件后，根据实际导出函数选择其 HTTP 协议：普通 HTTP 导出 `handleHttp` / `readHttp` / `cancelHttp`；媒体服务导出 `openMedia` / `handleControl`，并要求已授予 `source.media.read`。不增加第二套运行时权限、媒体清单标记或插件类型。提供了媒体读取权限的普通 HTTP 插件仍然走普通 HTTP 协议。

## 启动监听

```js
export async function onStart() {
  const server = await http.listen({
    host: '0.0.0.0', // 仅需要本机访问时使用 127.0.0.1
    port: 17331,    // 0 表示由操作系统选择空闲端口
    requestTimeoutMs: 30000
  })
  // server.localOrigin、server.addresses、server.port、server.pid
}
```

监听应在 `onStart` 中启动（入口初始化完成后）。`http.describe()` 获取当前监听信息；一个独立进程只有一个监听器。端口占用时报错，由插件决定是否选择空闲端口。普通 HTTP 服务的局域网入口只允许本机和实际物理网卡同一私有 IPv4 子网，公网和无关子网不允许进入业务路由。插件负责自己的 Host、Origin 和访问令牌规则。MCP 的令牌依然是可选配置：留空表示同一局域网客户端可以访问已授权的服务。

## 处理及流式响应

普通 HTTP 插件导出下列三个异步入口。HTTP 传输由公共运行时提供，路由、认证和协议处理属于插件。

- `handleHttp({id, method, path, headers, body, peer})` 返回 `{status, headers, stream}`；无响应体时 `stream: false`。
- `readHttp({id})` 按需返回 `{done: false, data}`，其中 `data` 是不超过 64 KiB 的 Base64 字节片；结束返回 `{done: true}`。
- `cancelHttp({id})` 在连接断开或超时后取消相应请求及流；清理应可重复执行。

运行时提供 Request、Response、Headers 和用于流式 HTTP 的 Web Stream 基础能力，无需安装 Node.js。独立进程内部可使用现有媒体拉流能力；小爱依然通过一个端口完成本机控制和已鉴权的 LAN 媒体请求。

## HTTP 请求超时与取消

普通 QuickJS `fetch` 及已有低层 `httpRequest` 默认 **6000ms**，从请求进入宿主开始，以 Rust 独立 I/O 调度的绝对截止时间约束连接、发送、接收及排队，超时真正释放底层请求资源。自动重定向共享同一总预算，不会每跳重新开始计时。选择更短或更长的有限预算时，fetch 使用既有 `X-Fetch-Timeout-Ms`（1–120000ms）；该控制头不会传给远端。低层 `httpRequest(url, optionsJson)` 的已有 `timeout_ms` 字段采用同样范围。

```js
const controller = new AbortController()
const result = await fetch(url, {
  headers: { 'X-Fetch-Timeout-Ms': '12000' },
  signal: controller.signal
})
// controller.abort() 真正取消这个请求；不会取消同一进程的其他 HTTP 请求。
```

超时和取消分别使用公共 ErrorCode 的 `TIMEOUT` / `CANCELLED`（JS Error 名为 TimeoutError / AbortError）；无无限等待选项。手动处理重定向以收集 Cookie 的调用者应把剩余总预算传入下一跳；小爱已有的登录请求工具遵守此规则。

`http.listen` 普通请求默认 6000ms，可通过原有 `requestTimeoutMs` 设定 1000–30000ms。已认证的本机媒体控制请求允许以同一 `X-Fetch-Timeout-Ms` 明确有限覆盖（1–30000ms），例如登录长轮询/转码预处理。流式响应在首帧后使用每次读取的空闲超时，不把整段音频或事件流限制为六秒。客户端断开时取消所属读取及 worker 等待；已接受的播放、写入类指令仍有独立有限执行期限，不因关闭页面而撤销声音输出。

## Mono 服务与生命周期

已知服务直接调用原有 `services.call`。MCP 插件从通用 `services.catalog` 请求 `{ extension: "org.mono.mcp", after: null }`，自行把授权的 Remote 贡献转换为 MCP 工具和资源；其他协议插件可用自己的扩展标识（参见 [Remote 扩展贡献](builtin-remote-services.md#通用-remote-扩展贡献)）。调用仍进行服务权限和提供方身份校验，不绕过 Mono 数据库。请求选项可传入 `{requestId, timeoutMs}`。

```js
const result = await hostRequest('services.call', JSON.stringify({
  serviceId, method, params, expectedProvider
}), JSON.stringify({requestId, timeoutMs}))
```

取消使用已有 `services.cancel` 和相同的 requestId。设置通过已有 `config.get` 读取。

启用插件时装载 HTTP 后端；插件自身页面可通过现有的插件管理服务查询并启动/停止自己同一版本的后台。不需要为每个插件增加启动和停止接口。停用或退出时回收独立进程及监听端口。

## 本地回归

构建 `cargo build --manifest-path src/mono-desktop/Cargo.toml --example host_js_http_worker` 后运行：

- `python -B scripts/test-mcp-quickjs-http.py <测试程序> <MCP entry.mjs>`
- `python -B scripts/test-host-js-http-worker.py <测试程序> <小爱 entry.mjs>`

两者使用测试数据验证实际 QuickJS 进程与 HTTP 请求，不连接实体音箱或修改正在使用的 Mono 配置。

媒体转码由通用 [Mono 音频转码服务](audio-transcode-service.md) 的 Rust 原生实现完成，不需要系统 FFmpeg。独立 HTTP worker 直接调用相同实现，避免跨进程传输音频 PCM。
