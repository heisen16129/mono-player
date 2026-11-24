# 插件目录

第三方插件每个一个源码子目录，可安装的 `.mono-plugin` 包直接放在对应源码目录中。

- `gdstudio-standard/`：GD 音乐台新体系来源及其候选安装包。
- `apple-music-lyrics/`：Apple Music 风格的播放页歌词样式。
- 内置插件当前源码在 `src/plugins/`，随应用编译。
- 新体系开发测试夹具在 `examples/plugins/`。

旧版插件运行时和兼容接口已移除；未改造的旧插件源码保留在 `plugin/`，作为迁移参考，不接入应用构建和运行。
