# Node.js 运行时资源

此目录保存内置 Rust 插件 `mono.node-runtime` 使用的 JS 加载器与固定平台资源清单，不提供前端页面。

- `loader/bootstrap.mjs`：可信进程引导、内部控制协议版本 3、取消和退出。
- `loader/host.ts`：装配现有 ESM Cordis 业务插件。
- `loader/host-api.ts`：按业务插件身份连接宿主服务。
- `resources/runtime.json`、`resources/LICENSE`：固定 Node 版本、平台哈希和许可证。

执行 `npm run plugins:rebuild:node:prepare` 准备产物。开发缓存为 `.reference/plugin-node-runtime/current-<platform>`，发行包映射到 `plugin-node-runtime/current`。加载器修改后必须重新准备资源。

Rust 清单、依赖、服务及实例管理位于 `src-tauri/src/plugin_host/node_runtime/`。运行时通过 `mono.subprocess` 创建进程，不使用系统 PATH 中的 Node，也不在启动时安装 npm 依赖。

目前保持 `.mjs` 默认导出 Cordis 插件的入口契约。公共 `axios`、`crypto-js` 和 CommonJS 适配属于第二阶段，尚未提供。

详见 [Node.js 运行时插件开发文档](../../../docs/node-runtime-plugin-development.md)。
