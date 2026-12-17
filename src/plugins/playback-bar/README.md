# mono.playback-bar 播放控制归属

`PlaybackControls.vue` 装配底部播放栏和歌词页播放栏。播放和进度组件直接使用播放服务，读取当前歌曲与播放时钟；歌词渲染器无需传入操作回调。

## Slot 结构

```text
player.bar
└─ player.cover (single)

player.controls (single, App-owned slot)
├─ player.favorite-actions (list)
├─ player.transport-before (list)
├─ player.transport-after (list)
├─ player.actions (list)
└─ player.secondary-actions (list)
```

- 底部播放栏传入 `scene: 'dock'`，歌词页传入 `scene: 'lyrics'`。
- 歌词页隐藏控制栏时，通过同一插槽传入 `progressOnly: true`，只显示进度条。
- `PlaybackControlsOutlet` 由默认底栏和歌词层各自挂载；替换主页不影响歌词层的播放控件。
- 各功能插件自行注册按钮、处理点击和清理贡献；控制区域不向 App 转发业务操作。
- 进度拖动预览由进度组件保存，提交时调用播放服务；切歌时清除预览。
