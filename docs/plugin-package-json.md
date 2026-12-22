# 插件只读 package.json

插件元数据写在 `package.json` 的 `mono.plugin`，Client 的服务依赖写在 `mono.client.inject`（Cordis）和 `mono.client.hostRequires`（宿主），Host 的依赖写在 `mono.host.requires`。这些字段直接由宿主读取，不生成 `manifest.json`。新的 Client 打包会从依赖配置生成 `ui.mjs` 导出的 Cordis 等待列表。

- `mono.plugin.modules` 仍保留 Host/Client 的模块 ID、入口、服务导出、私有范围等。已经写在 `mono.client` 或 `mono.host` 的依赖不要在模块内重复声明。
- 同一份声明内有多个 Host 模块时，用 `mono.host.modules` 按模块 ID 分列依赖。
- 内置插件从应用内嵌配置读取，第三方插件从经过完整性检查的安装包读取。声明不会授予权限。
- 不读取旧版 manifest.json。旧包必须按新格式重打包；宿主不会因此删除已有插件文件和用户数据。
- `npm run plugins:deps:check` 只检查，不写文件。
