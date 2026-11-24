# mono.track-table 歌曲列表插件

## 职责

提供歌曲表格 UI；不保存歌曲数据，不执行下载或播放业务。业务页面传入歌曲、当前播放状态、收藏及下载状态，并处理组件发出的操作事件。

- `components/`：12 个私有表格组件，含表头、歌曲行、单元格和操作按钮。
- `composables/`：7 个表格私有逻辑，含分页、定位、交互、状态和列布局。
- `types/trackTable.ts`：表格参数、事件和插槽契约。
- 小封面由 mono.track-cover 插件提供，表格与播放队列声明依赖后使用。

## 使用

消费者 manifest 的 requires 和入口 inject 必须声明 `mono.track-table`。入口通过现有 `withPluginContext` 给页面提供所属插件上下文，组件通过 `usePluginContext()['mono.track-table'].component` 获取表格。

使用与原表格相同的 props、事件、extraHead/extraCells 插槽；组件 ref 仍提供 loadNextPage 和 scrollToTrack。表格沿用页面的封面资源 provider 和现有播放器状态，不新增 Remote、播放状态副本或轮询。

服务由 Cordis provide 管理，依赖等待和卸载跟随 Loader 生命周期；没有全局永久组件注册。消费插件为 artists、workspace、discover、downloads。

## 开发完成记录

- 已注册前端模块、Rust 内置清单和 desktop profile。
- 已迁移私有组件、逻辑及类型，删除旧位置文件。
- 四个消费插件已改为声明依赖并使用组件服务。
- 已加入中文说明与英文、日文插件名称。
- 验证通过：vue-tsc 类型检查、Vite 生产构建、cargo check --lib。
- 清单检查通过：内置/profile 各注册一次、四个消费者声明依赖、无旧表格组件或逻辑文件残留。
- 桌面交互尚未实际验收，由用户验收。
