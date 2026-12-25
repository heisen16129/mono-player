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

## Mono 服务与生命周期

已知服务直接调用原有 `services.call`，MCP 的动态列表沿用 `services.catalog`。调用时按原有服务权限和提供者身份校验，不访问 Mono 数据库。宿主请求可传入 `{requestId, timeoutMs}`：

```js
const result = await hostRequest('services.call', JSON.stringify({
  serviceId, method, params, expectedProvider
}), JSON.stringify({requestId, timeoutMs}))
```

取消使用已有 `services.cancel` 和相同的 requestId。设置通过已有 `config.get` 读取。

启用插件时装载 HTTP 后端；插件自身页面可通过现有的插件管理服务查询并启动/停止自己同一版本的后台。不需要为每个插件增加启动和停止接口。停用或退出时回收独立进程及监听端口。

## 本地回归

构建 `cargo build --manifest-path src-tauri/Cargo.toml --example host_js_http_worker` 后运行：

- `python -B scripts/test-mcp-quickjs-http.py <测试程序> <MCP entry.mjs>`
- `python -B scripts/test-host-js-http-worker.py <测试程序> <小爱 entry.mjs>`

两者使用测试数据验证实际 QuickJS 进程与 HTTP 请求，不连接实体音箱或修改正在使用的 Mono 配置。

媒体转码由通用 [Mono 音频转码服务](audio-transcode-service.md) 的 Rust 原生实现完成，不需要系统 FFmpeg。独立 HTTP worker 直接调用相同实现，避免跨进程传输音频 PCM。
