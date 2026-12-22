# Folia 来源
项目：https://github.com/chthollyphile/folia-major 。作者 chthollyphile 和 Folia 贡献者。
`ui/upstream/{blockTemplates,blockReflows,layout,wallSlots}.ts` 原样取自本地 Folia 0.7.25 源码归档（SHA-256 9a4f17fd924942ce3407e6e9005dc3cccfd929578b395e820b551eda3041a91d）的 `src/components/wall/`。Folia 的 `src/library/suites/bravais/bravaisWallShape.ts` 用同一套 `getBlockSlots` 生成 Bravais 方块墙。源文件保留在本插件目录，许可证为 AGPL-3.0。界面、曲库与播放桥为 Mono 的独立适配。未使用上游预览封面。

本版另直接使用 Folia 的 wallView、wallSlots、startTile、wallPanMotion、seamPlan 及 Bravais frame/constants，并载入上游 wall、bravais、bravaisHome、bravaisSeamLooks、bravaisTileKinds 样式。源文件保存在 ui/upstream。Mono 仅适配输入事件、曲库、封面、播放和插件壳。

封面展开、切换与收起的重排基于 Folia 的 wallReflowMotion.ts、bravaisReflowMotion.ts 与 useBravaisReflowDriver.ts。Mono 适配使用同一单位块的弹簧参数与采样方式，在同一帧更新选中封面和邻居的实际矩形，保留键盘交互与减少动态效果支持。

1.0.7 的镜头让位、有限筛选和换分类波浪动效使用 Folia 的 revealRect.ts、bravaisPosterReveal.ts、bravaisFiniteWall.ts 和 bravaisWallWave.ts；Mono 独立适配曲库、单曲操作、专辑拼贴与封面飞入/飞回，保留原许可。

信息条的八种纸面预设取自 Folia 的 src/utils/libraryWallSeamStyle.ts（AGPL-3.0），墙面和设置预览共用这些预设。墙后画面使用 Mono 的封面和歌词服务。
