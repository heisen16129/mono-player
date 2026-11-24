# mono.window-controls 窗口控制插件

私有组件和 composable 管理最小化、最大化／还原及关闭请求。保持现有窗口操作和 requestClose 事件；关闭设置／托盘行为仍由现有宿主处理。

正常界面由插件注册 shell.window-controls single Slot，布局只保留扩展位置，卸载撤销贡献。App 启动／恢复界面通过 recovery.ts 显式引用同一实现，避免插件加载失败后无法关闭窗口；不复制实现，不要求故障恢复等待插件启动。

旧共享组件和 composable 路径已删除。已更新内置清单、profile、名称说明。桌面窗口操作待用户验收。

验证通过：类型、生产构建、Rust 检查及正常界面 Slot、独立恢复入口、内置身份和旧路径清理检查。
