# 人声／伴奏分离

从 `plugin/stem-separation` 迁移到 API 2，插件 ID 为 `org.mono.stem-separation`。

## 安装与使用

安装 `org.mono.stem-separation-2.0.5.mono-plugin`，启用 Mono Node.js 运行时及本插件，在侧栏打开“人声 / 伴奏分离”。首次点击“一键准备”下载独立 Python、PyTorch、Demucs 和模型。也可在插件配置中设置已有 Python 路径及计算设备。

支持选择单个音频或文件夹，顺序分离、取消、进度查询、输出缓存和查看人声／伴奏文件。关闭页面不会停止任务；停用插件会取消任务并清理子进程。

环境和输出持久保存于用户目录下 `.mono/plugin-data/org.mono.stem-separation/`。不会自动搬迁或删除旧插件数据，不进入 Mono 的公共缓存清理。可使用旧环境的 Python 路径，输出按新版独立目录保存。

## 实现

- `backend/`：保留旧版分离引擎、环境准备、Python 工作进程和批处理逻辑。
- `backend/service.mjs`：由 Mono Node 运行时加载，通过 `ctx.remote.expose()` 发布服务，不自行启动 HTTP 服务。
- `control.json`：私有 Remote 服务 `org.mono.stem-separation.control` 的方法契约，页面调用后解码 JSON 结果。
- `ui/`：Vue 页面，文件选择及结果定位使用 `mono.file-operations-host-service`，无需旧 SDK。
- `manifest.json`：API 2 清单、权限、Node 后台和宿主配置。菜单入口声明到 `mono.navigation-menu`（list），页面单独声明到 `main.page`（keyed）；点击入口打开 `package:org.mono.stem-separation` 面板。

构建：`node plugins/stem-separation/build.mjs`

打包：`node scripts/pack-plugin.mjs plugins/stem-separation/dist/source plugins/stem-separation/org.mono.stem-separation-2.0.5.mono-plugin`

页面构建与宿主打包校验已通过；未启动安装环境、下载模型或执行真实音频分离。旧版原目录保留。
