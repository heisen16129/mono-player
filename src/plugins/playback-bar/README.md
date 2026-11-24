# mono.playback-bar 播放控制归属

播放按钮、切歌、收藏、进度条、音质和歌词格式菜单等私有界面位于本插件的 `components` 下。
`PlaybackControls.vue` 负责统一装配；歌词渲染器不导入这些组件。

## Slot 结构

```text
player.bar                         播放栏贡献
└─ player.controls (single)        本插件提供统一控制区域
   ├─ player.actions (list)        定时关闭等前置操作
   ├─ player.controls.extra (list)  速度、音量等独立插件
   └─ player.trailing-actions      播放队列等尾部操作
```

- 底部播放栏传入 `scene: 'dock'`；歌词页传入 `scene: 'lyrics'`。
- 歌词页隐藏控制栏时，仍通过同一 Slot 传入 `progressOnly: true`，只显示进度条。
- 共用同一个 PlayerDockController 的计算状态和操作；统一区域不创建播放运行时、计时器或后端订阅。操作仍进入原有播放服务与 ctx.remote 调用路径。
- 歌词页通过 controller.controlsOutlet 使用声明方捕获的 Slot 权限，不能直接从歌词贡献解析另一贡献的子 Slot，也不放宽 registry 授权。
- 子功能仍由各自插件注册和清理，播放控制贡献卸载时其子 Slot 随之撤销。没有保留歌词页自己的备用播放按钮、音量条或进度条实现。
- `VerticalRangeRail.vue` 已分别归入音量和速度插件的私有组件目录，原共享路径已删除。

## 完成记录

2026-11-04：迁入 8 个私有组件，统一两个显示场景及收起模式，音量和速度改为注册 `player.controls.extra`；删除旧引用、旧 actionsOutlet 和重复歌词播放控制。

验证：前端类型检查和 Vite 构建通过；使用真实 Slot registry/renderer 完成两个场景的服务端渲染、共用音质、子 Slot 授权及控制贡献卸载清理检查。未新增永久测试脚本；实际桌面显示和操作由用户验收。
