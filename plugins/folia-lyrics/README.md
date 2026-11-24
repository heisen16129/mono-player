# Folia 歌词样式

这里的插件从 Folia 源码注册表读取样式 ID，从各样式入口和简体中文文案读取名称。每个样式有独立安装包，安装并启用后出现在 Mono 的「歌词样式」列表。实时预览与歌词页加载同一个渲染入口。

共 17 个原版渲染器。随机切换由 Mono 自带入口提供。

## 构建

在 Mono 仓库根目录执行以下命令。上游源码默认读取 .reference/folia/upstream，也可用 FOLIA_SOURCE 指向同版本源码。Mono 根目录需要已安装前端依赖。

```powershell
npm --prefix plugins/folia-lyrics ci
node plugins/folia-lyrics/build.mjs --pack
node plugins/folia-lyrics/verify.mjs
```

安装包输出到 packages 目录。验证脚本使用本机 Edge，在模拟 Mono 消息连接和隔离页面规则下检查每个入口能否挂载。

上游为 Folia Major 0.7.25，归档 SHA-256 为
9a4f17fd924942ce3407e6e9005dc3cccfd929578b395e820b551eda3041a91d。
详见 NOTICE.md。莫奈的背景在插件页面运行原版绘制函数。雾笺使用原版字体笔画回退路径。

16 个有独立调校的样式在 Mono「歌词动画」页显示自己的设置。安装包由 Folia 的调校注册和默认值生成，参数经过原版合并和校验后传给预览与播放。静止在原版没有独立动画面板。

此处接入了原版公开的滑杆、开关、选项和相应的画布质量参数。原版面板中的图片及自定义素材管理、组合编辑控件、鼓点分析与实时频谱还未接入。

凝彩 1.0.7 可在歌词播放页右上角的「画布图片」中导入和移除素材，
调整对齐、缩放和透明度。素材保存在插件自己的文件存储中。
需授予凝彩插件文件存储读、写、删除及配置读写权限。
Mono 的预览会话目前没有插件文件存储权限，素材通过实际歌词播放页验收。

群唱 1.0.7 可在歌词播放页右上角分别管理「自定义头像」和「自定义表情」。
两类素材合计最多 16 张，存储和配置权限与凝彩相同。删除某类最后一张
图片时，该类回到封面头像或内置表情。莫奈 1.0.7 的「立绘」入口也在播放页右上角。

从 1.0.13 起，歌词画面移除了手动导入鼓轨和 Beat This! 模型的入口。
模型分析代码保留，自动读取当前歌曲并运行分析仍待接入。

## 2.0 unified package

Build with `node plugins/folia-lyrics/build.mjs --pack`. The output is
`packages/folia-lyrics-2.0.0.mono-plugin` (`org.mono.folia-lyrics`). It registers all
17 styles, preserving the previous renderer IDs. Each style stores only changed
settings in its own configuration field. The three image lists have separate
fields; image bytes remain in plugin file storage. Plugin-owned controls render
inside the animation settings panel.

The unified package requires the updated Mono renderer catalog. Existing split
packages and their stored configuration/assets are not automatically migrated.
Keep installed split packages until any custom assets have been transferred.
When both are enabled, the unified package supplies the renderer entries.
