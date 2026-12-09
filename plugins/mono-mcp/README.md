# MCP 服务 Node 插件

当前交付：51 个工具、2 个资源，业务复用现有 Remote；旧 Rust MCP 已删除，真实桌面业务验收待完成。

- 插件 ID：org.mono.mcp，单 Node 通用服务模块。
- 本地地址：http://127.0.0.1:17331/mcp。
- 官方 MCP SDK v2，现代 Streamable HTTP，不支持旧协议或旧 Bridge。
- 连接令牌可选：留空不校验 Authorization，填写后使用 Authorization: Bearer <连接令牌>。不接收浏览器 Origin 请求，不提供 CORS。

## 构建

在仓库根目录运行 `npm ci --prefix plugins/mono-mcp --ignore-scripts`，然后 `npm run build --prefix plugins/mono-mcp`。输出 org.mono.mcp-1.0.0.mono-plugin。依赖已打包，不需要在安装机器执行 npm。

## 安装与运行

安装插件包，查看并授权权限，连接令牌可留空；填写时使用 32–256 位字母/数字/下划线/短横线组成的随机令牌。重启更新后的宿主后，旧 Rust MCP 不再自动启动。

启动后台成功才显示运行中；无效配置、端口冲突均返回启动失败。停止后释放监听端口。沿用普通 Node 插件的 profile 启动选择，不使用 mcpAutoStart。

当前提供 org.mono.mcp.control.status，只返回 running、endpoint、pid，不返回连接凭据。工具、资源通过 services.catalog 按依赖和权限发现，再通过 ctx.remote 执行。曲库、播放、音源、歌词、歌曲信息、下载和定时关闭已声明工具，是否出现在目录中取决于对应业务服务是否运行、插件依赖与授权。

## 配置

| 字段 | 规则 |
| --- | --- |
| port | 整数 1–65535，默认 17331；固定监听 127.0.0.1 |
| requestTimeoutMs | 整数 1000–30000，默认 30000 |
| accessToken | 可留空；填写时 32–256 位，配置面板遮罩显示，不代表磁盘加密 |

请求体不设人为字节上限，最多 8 个处理中的 HTTP 请求，超限返回 503，无内部排队。配置修改沿用停止后台、保存、重新启动的流程。

开发进度与验收以 docs/plugin-rebuild/mcp-node-plugin-development-plan.md 为准。


## 业务提供方接入

在已有 Remote 导出上附加可选 mcp 元数据，工具指向本服务的真实方法，输入/输出复用该方法契约。例如：

```js
ctx.remote.expose({
  namespace: 'org.example.business', service: 'org.example.business', version: '1.0.0',
  methods: { read: { input: { type: 'object', properties: {}, additionalProperties: false }, output: { type: 'object' } } },
  mcp: { tools: [{ name: 'org.example.business__read', description: '读取业务状态', method: 'read' }] },
});
```

提供方仍须按现有规则 provide 自己的服务。MCP 消费方 manifest 需声明该服务 requires，并获得目标方法所需权限，元数据不能授予权限。当前包已声明曲库和播放可选依赖；新增其他 namespace 仍需更新依赖和授权，不能仅复制示例就获得调用授权。

工具/资源目录每页最多 16 项/48 KiB；目标停止后后续目录撤销，并清理已挂载句柄。expectedProvider 约束目标实例，旧请求不会转发给新实例。


## 当前业务入口

MCP 工具直接复用现有 Remote：曲库 list/search/playlists/favorites、扫描 startScan/scanResult/cancelScan；播放 readState/readQueue、按 ID 播放与控制；音源 providers/openSearch/nextSearch/cancelSearch/lyrics/resolveCover；定时关闭 get/start/clear/pause/resume。

不保留专门为 MCP 新增的摘要分页、字段截断、歌词/封面分段接口。Node 消息和 MCP HTTP 请求体不再设置人为字节上限。认证、业务权限、参数契约和生命周期仍由原系统检查。音源原有搜索使用会话接口，按 nextSearch 的原契约返回 JSON 字符串。

需要更新宿主、重新安装本包并确认权限。整体阶段及实际验收状态见开发文档最新回写，旧 MCP 删除已完成，真实桌面验收仍待完成。


## 完整工具清单

| 服务 | 工具方法 |
| --- | --- |
| mono.library-host-service | startScan, scanResult, cancelScan, list, search, latest, recent, statistics, directories |
| mono.favorite-host-service | favorites |
| mono.playlist-host-service | playlists |
| mono.playback-host-service | isPlaying, pause, stop, seek, resume, playTrackById, readState, setSpeed, changeQuality |
| mono.audio-output-host-service | setVolume, setMuted |
| mono.playback-queue-host-service | readQueue, startQueue, setPlaybackMode, next, previous |
| mono.source-access | providers, openSearch, nextSearch, cancelSearch, lyrics, resolveCover, qualities |
| mono.sleep-timer-host-service | get, start, clear, pause, resume |
| mono.download-host-service | snapshot, enqueue, pause, resume, retry, clearRecord, saveLyrics, saveCover |
| mono.local-lyrics-host-service | resolve, parseLyrics |
| mono.track-info-host-service | readCoverOriginal, readAudioInfo |

资源：mono-mcp://mono.sleep-timer-host-service/state、mono-mcp://mono.download-host-service/tasks。


## 系统设置插槽

1.0.1 包含独立的 `ui/index.html` 隔离页面，通过 manifest 的 `settings.system.extensions` 插槽显示在系统设置中。Mono 不再包含 MCP 专用组件。
页面使用宿主通用生命周期接口启停本插件后台；只能操作本包当前版本。连接地址、当前生效的令牌和可用能力由插件后台返回。控制服务仅对本包 `page` 模块开放；`status` 仍不返回凭据，`connection` 返回本页复制连接配置所需的凭据。
后台停止时页面仍可打开，显示已保存配置并支持启动。配置预览遮罩令牌，复制时使用实际令牌。停用或卸载插件会自动撤销插槽贡献。
