# Mono 通用 HTTP 服务

`mono.http-server` 是 Host 内置 Rust 插件，取代原来仅用于浏览器的 `mono.webserver`。插件始终可用，但没有默认开放的监听端口。Web、小爱、MCP 使用同一个 HTTP 监听能力，同时各自保留端口、安全策略和进程生命周期。

| 监听者 | 默认端口 | 绑定 | 执行位置 |
|---|---:|---|---|
| Web 界面 | 17332 | 127.0.0.1 | Mono Host |
| MCP | 17331 | 0.0.0.0（连接私有局域网） | 独立 QuickJS worker |
| 小爱 | 17843 | 0.0.0.0（连接私有局域网） | 独立 QuickJS worker |

## 第三方 Host JS

在模块声明 `http: true`，已有 `runtime.host-js.execute` 与 `services.call` 权限，以及 `mono.host.requires` 声明：

```json
{ "serviceId": "mono.http-server", "version": "^1.0.0" }
```

插件保留原有 Web HTTP handler，并调用通用入口：

```js
const listener = await http.listen({ host: '127.0.0.1', port: 0 })
console.log(await http.describe())
await http.close()
```

`http.listen` 在独立 worker 的原生 Rust 适配器中调用同一个 `mono.http-server` Remote 服务，依照真实调用者身份保留端口、完成本进程 TCP bind、登记真实监听地址，再注册本进程路由。`reserveListener`、`registerListener`、`releaseListener` 是这套适配器的控制面合同，`listeners` 只返回自身监听的安全元数据。调用者身份、权限及 HTTP 声明由 Host 现有 Remote 网关校验。记录绑定到插件实例的授权 lease；插件停止时既有 subprocess 服务结束该 worker，实际端口释放，记录自动失效。

Web 的内置路由通过同一个 Manager 接入公共 Rust 监听与关闭实现；不用额外启动 worker。关闭 Web 只退役 Web 路由及会话，不撤销 HTTP 基础能力或第三方监听。

## 安全边界和数据面

- HTTP 本机/私有局域网访问由公共 transport 根据实际 socket peer 校验。不能使用伪造 Host 请求头代替连接地址。
- Web 仍保持既有 cookie、连接令牌与 CSRF；MCP 继续按用户配置使用可选访问令牌；小爱控制接口仍为本机专用，音频使用独立媒体能力和令牌。
- 不将任意插件 HTTP 路由挂载到 Web 鉴权域。每个插件独立监听，禁止跨实例注册、释放、冲突占用。
- 音频、Range、SSE、HTTP 流均在原监听进程直接响应；中央 Host 只传递监听元数据，不对音频转发。
- 外向 HTTP/fetch 仍使用现有 HTTP 客户端能力，不经过 HTTP 服务端。

## 主要实现

- `src/mono-host/src/plugin_host/http_server/`：Host plugin、Remote 登记、公共传输、独立 worker 路由。
- `src/mono-host/contracts/src/http-server-remote.json`：公开 Remote 合同。
- `src/mono-host/src/plugin_host/web/`：只保留 Web 配置、认证、页面资源和路由。
