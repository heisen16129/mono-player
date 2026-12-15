# MineRadio 歌词

Mono API v2 的第三方歌词样式，沿用旧版 MineRadio 2.1.0 的 Three.js 舞台、歌词和视觉预设。预览与播放页加载同一个页面。播放页通过 Mono Remote 的 `mono.playback-host-service.audioFrame` 订阅原始音频帧，继续使用旧版的 FFT 与节拍分析。设置弹窗的只读预览使用歌词快照驱动时间。

在 Mono 插件管理安装 `org.mono.mineradio-lyric-1.1.32.mono-plugin` 并启用。授予歌词、播放状态、封面读取和配置权限，以及订阅服务事件权限。在「设置 → 歌词 → 歌词动画样式」直接选择 Emily 专辑封面、滚筒等独立样式卡片，在右侧「歌词动画」调整该样式的基础画面、粒子与专属动效。各样式独立保存。

`音域回响 · WE` 运行插件内的 Sonic Workshop 动效。旧版的原生 Wallpaper Engine 窗口交互、独立播放控制和账号功能由各自的运行环境处理，本包使用 Mono 的播放栏。

在仓库根目录构建：

```powershell
node plugins/mineradio-lyric/build.mjs
node scripts/pack-plugin.mjs plugins/mineradio-lyric/dist plugins/mineradio-lyric/org.mono.mineradio-lyric-1.1.32.mono-plugin
```

构建使用 `plugin/mineradio-original-lyrics/ui/upstream/public` 中已有的上游源码和资源。许可证与来源说明见 LICENSE、NOTICE.md、UPSTREAM-NOTICE.md、THIRD_PARTY_PORTS.md。

1.1.30：配合支持歌词内容订阅的新版 Mono，首次读取后由宿主推送已解析的歌词和样式变化，播放进度跟随播放时钟，不再每 350 毫秒读取歌词快照。旧宿主不支持这条内容订阅。

1.1.31：收到切歌事件后直接解析随歌曲推送的原始歌词，缺失时才查当前歌曲，不等主歌词页，不恢复轮询。
