# OneMusic 汽水 · Mono 音源插件

插件 ID：`org.mono.nairocy-qishui`，版本：1.0.0。使用 Mono 已有 Host JS 运行时，无需 Node 或计时器。

原脚本作者：onemusic。原文件：https://music.nairocy.com/file/%E6%B1%BD%E6%B0%B4_onemusic.js

原文件 SHA-256：`ebe54592fad575aac5401268106eb0dfdc25702d8653d5d934473ca0bc786c2f`

提供在线搜索、播放地址解析、LRC 歌词及搜索结果封面。平台原始参数保留在 `track.sourceRaw`；播放、歌词及封面接口均只接收完整 `track`。音质配置与播放栏显示使用同一份定义。原脚本可能跨源匹配或降低音质，无法确认实际档位时显示“自动音质”。

在 Mono 插件页选择本目录的 `org.mono.nairocy-qishui-1.0.0.mono-plugin` 安装。独立构建命令：`node plugins/nairocy-qishui/build-host-js.mjs`。

实现说明及共用检查见相邻 `nairocy-shared/README.md`。原脚本文件保持不变，修改只作用于插件构建副本；原作者权利及来源授权不因转换而改变。
