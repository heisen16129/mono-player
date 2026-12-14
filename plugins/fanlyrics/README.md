# 扇形歌词

Mono API v2 可安装歌词样式。沿用旧版扇形排布、弧形封面和逐字高亮。使用 Mono 的背景、字体、颜色和播放栏。扇形角度、行距、远处模糊与缩放、封面显示可在「歌词动画」调整。

在插件管理安装 `org.mono.fanlyrics-2.0.16.mono-plugin` 并启用，然后在「设置 → 歌词 → 歌词动画样式」选择「扇形歌词」。设置弹窗和播放页共用扇形渲染。

在仓库根目录运行：

```powershell
node plugins/fanlyrics/build.mjs
node scripts/pack-plugin.mjs plugins/fanlyrics/dist plugins/fanlyrics/org.mono.fanlyrics-2.0.16.mono-plugin
```

渲染源码源自旧版扇形歌词与 BetterLyrics 的 Mono 适配，详见 LICENSE 和 NOTICE.md。
