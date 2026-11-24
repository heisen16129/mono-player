# Apple Music 歌词

API v2 的可安装歌词样式。保留封面舞台、逐词进度、歌词跟随与点击跳转。背景、字幕、播放栏和队列复用 Mono；样式参数在「歌词动画」中配置。

歌词渲染使用 [AMLL Core 0.5.0](https://github.com/amll-dev/applemusic-like-lyrics)，其许可证为 GPL-3.0。

在仓库根目录构建和打包：

```powershell
node plugins/apple-music-lyrics/build.mjs
node scripts/pack-plugin.mjs plugins/apple-music-lyrics/dist plugins/apple-music-lyrics/apple-music-lyrics-3.0.8.mono-plugin
```

在 Mono 插件管理中安装并启用，然后打开「设置 → 歌词 → 歌词动画样式」，从左下角选择 Apple Music 歌词。
