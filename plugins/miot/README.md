# 小爱音箱（Miot）

小爱音箱 API v2 安装包内含隔离界面和 Node 后台。安装并授予所需权限后，在 Mono 插件管理里先点「启动后台」，再点「打开页面」。

界面通过 Mono 获取同包后台的连接地址和临时令牌，之后直接用本机 HTTP 发送控制请求，并通过 WebSocket 接收每秒播放状态。断线时退回轮询。对话记录仍使用轮询。后台从 Mono 曲库或音源取得音频位置，再由带凭据的局域网媒体入口转发。此版本需要支持 Miot 本机连接的 Mono。

当前从插件管理打开控制界面。旧账号和设置需重新录入。在线搜索结果可用于本次后台会话，不写入 Mono 曲库。播放栏弹窗、远程封面和实体音箱播放还需验证或继续适配。

在仓库根目录运行：

```powershell
npm ci --prefix plugins/miot
node plugins/miot/build.mjs
node scripts/pack-plugin.mjs plugins/miot/dist/source plugins/miot/org.mono.miot-2.1.4.mono-plugin
```
